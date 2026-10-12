/*
 * Copyright 2025 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

package cz.app72h.asistent.ui.modelmanager

import android.content.Context
import android.util.Log
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import cz.app72h.asistent.AppLifecycleProvider
import cz.app72h.asistent.common.SystemPromptHelper
import cz.app72h.asistent.common.getModelStorageDir
import cz.app72h.asistent.core.DeveloperOptions
import cz.app72h.asistent.customtasks.common.CustomTask
import cz.app72h.asistent.data.Accelerator
import cz.app72h.asistent.data.ConfigKeys
import cz.app72h.asistent.data.chooseAccelerator
import cz.app72h.asistent.data.BUNDLED_MODEL_ALLOWLIST_ASSET
import cz.app72h.asistent.data.DataStoreRepository
import cz.app72h.asistent.data.DownloadRepository
import cz.app72h.asistent.data.EMPTY_MODEL
import cz.app72h.asistent.data.Model
import cz.app72h.asistent.data.parseModelAllowlist
import cz.app72h.asistent.data.ModelDownloadStatus
import cz.app72h.asistent.data.ModelDownloadStatusType
import cz.app72h.asistent.data.ModelFile
import cz.app72h.asistent.data.SOC
import cz.app72h.asistent.data.SystemPromptRepository
import cz.app72h.asistent.data.TMP_FILE_EXT
import cz.app72h.asistent.data.Task
import cz.app72h.asistent.data.markInitializationFailed
import cz.app72h.asistent.data.markInitializationStarted
import cz.app72h.asistent.data.markInitialized
import cz.app72h.asistent.data.resetInitialization
import cz.app72h.asistent.proto.Theme
import com.google.ai.edge.litertlm.Contents
import dagger.hilt.android.lifecycle.HiltViewModel
import dagger.hilt.android.qualifiers.ApplicationContext
import java.io.File
import java.util.concurrent.ConcurrentHashMap
import javax.inject.Inject
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

private const val TAG = "AGModelManagerViewModel"
private const val PLACEHOLDER_FILENAME = "placeholder"
private const val UNPACKED_FILE_EXT = "unpacked"

data class ModelManagerUiState(
  /** A list of tasks available in the application. */
  val tasks: List<Task>,

  /** A map that tracks the download status of each model, indexed by model name. */
  val modelDownloadStatus: Map<String, ModelDownloadStatus>,

  /** Whether the app is loading and processing the model allowlist. */
  val loadingModelAllowlist: Boolean = true,

  /** The error message when loading the model allowlist. */
  val loadingModelAllowlistError: String = "",

  /** The currently selected model. */
  val selectedModel: Model = EMPTY_MODEL,

  val configValuesUpdateTrigger: Long = 0L,

  /**
   * A map that tracks whether optional components are enabled for download for each model, indexed
   * by model name.
   */
  val downloadOptionalComponents: Map<String, Boolean> = mapOf(),

  /** A map that tracks the download status of optional extra data files, indexed by model name. */
  val extraDataDownloadStatus: Map<String, ModelDownloadStatus> = mapOf(),
) {
  fun isDownloadOptionalComponentsEnabled(modelName: String): Boolean {
    return downloadOptionalComponents[modelName] ?: true
  }

  fun getExtraDataDownloadStatus(modelName: String): ModelDownloadStatus? {
    return extraDataDownloadStatus[modelName]
  }

  /** Whether the model is fully on the phone, with every file downloaded with it. */
  fun isDownloaded(model: Model): Boolean =
    modelDownloadStatus[model.name]?.status == ModelDownloadStatusType.SUCCEEDED

  /** Whether the model's download is running, or was interrupted and resumes. */
  fun isDownloadUnderway(model: Model): Boolean =
    modelDownloadStatus[model.name]?.status.let {
      it == ModelDownloadStatusType.IN_PROGRESS ||
        it == ModelDownloadStatusType.PARTIALLY_DOWNLOADED
    }
}

/**
 * ViewModel responsible for managing models, their download status, and initialization.
 *
 * This ViewModel handles model-related operations such as downloading, deleting, initializing, and
 * cleaning up models. It also manages the UI state for model management, including the list of
 * tasks, models, download statuses, and initialization statuses.
 */
@HiltViewModel
open class ModelManagerViewModel
@Inject
constructor(
  private val downloadRepository: DownloadRepository,
  val dataStoreRepository: DataStoreRepository,
  private val lifecycleProvider: AppLifecycleProvider,
  private val customTasks: Set<@JvmSuppressWildcards CustomTask>,
  private val systemPromptRepository: SystemPromptRepository,
  @ApplicationContext private val context: Context,
  /** The developer screen's engine and model choices (dev build only). */
  val developerOptions: DeveloperOptions,
) :
  ViewModel()
{

  private val modelsDir = getModelStorageDir(context)
  protected val _uiState = MutableStateFlow(createEmptyUiState())
  open val uiState = _uiState.asStateFlow()

  private var _allowlistModels: MutableList<Model> = mutableListOf()
  val allowlistModels: List<Model>
    get() = _allowlistModels

  // Tracks the initialized backends for each model by model name.
  private val initializedBackends = ConcurrentHashMap<String, MutableSet<Accelerator>>()

  fun isFirstInitialization(model: Model): Boolean {
    val backend = getModelCurrentAccelerator(model)
    return initializedBackends[model.name]?.contains(backend) != true
  }

  open fun isDownloadOptionalComponentsEnabled(modelName: String): Boolean {
    return _uiState.value.isDownloadOptionalComponentsEnabled(modelName)
  }

  open fun setDownloadOptionalComponents(modelName: String, enabled: Boolean) {
    _uiState.update { currentState ->
      val newMap = currentState.downloadOptionalComponents.toMutableMap()
      newMap[modelName] = enabled
      currentState.copy(downloadOptionalComponents = newMap)
    }
  }

  fun getTaskById(id: String): Task? {
    return uiState.value.tasks.find { it.id == id }
  }

  fun getTasksByIds(ids: Set<String>): List<Task> {
    return uiState.value.tasks.filter { ids.contains(it.id) }
  }

  fun getCustomTaskByTaskId(id: String): CustomTask? {
    return getActiveCustomTasks().find { it.task.id == id }
  }

  fun getActiveCustomTasks(): List<CustomTask> {
    return customTasks.toList()
  }

  fun getSelectedModel(): Model? {
    return uiState.value.selectedModel
  }

  open fun getModelByName(name: String): Model? {
    for (task in uiState.value.tasks) {
      for (model in task.models) {
        if (model.name == name) {
          return model
        }
      }
    }
    return null
  }

  fun getAllModels(): List<Model> {
    val allModels = mutableSetOf<Model>()
    for (task in uiState.value.tasks) {
      for (model in task.models) {
        allModels.add(model)
      }
    }
    return allModels.toList().sortedBy { it.displayName.ifEmpty { it.name } }
  }

  open fun getAllDownloadedModels(): List<Model> {
    return getAllModels().filter {
      uiState.value.modelDownloadStatus[it.name]?.status == ModelDownloadStatusType.SUCCEEDED &&
        it.isLlm
    }
  }

  fun processTasks() {
    val curTasks = getActiveCustomTasks().map { it.task }
    for (task in curTasks) {
      for (model in task.models) {
        model.preProcess()
        // preProcess resets the Accelerator, also of a model that stays loaded.
        applyAcceleratorChoice(model)
      }
      // Move the model that is best for this task to the front.
      val bestModel = task.models.find { it.bestForTaskIds.contains(task.id) }
      if (bestModel != null) {
        task.models.remove(bestModel)
        task.models.add(0, bestModel)
      }
    }
  }

  /**
   * While a Test Run runs (dev build), the Accelerator of the configuration being tested, which
   * models load on instead of the Citizen's choice; null otherwise.
   */
  @Volatile var testAccelerator: Accelerator? = null

  private val _simulatesWeakPhone = MutableStateFlow(developerOptions.simulatesWeakPhone())

  /** The developer screen made the app act as on a phone too weak for the Assistant (dev only). */
  val simulatesWeakPhone: StateFlow<Boolean> = _simulatesWeakPhone.asStateFlow()

  fun simulateWeakPhone(on: Boolean) {
    developerOptions.simulateWeakPhone(on)
    _simulatesWeakPhone.value = developerOptions.simulatesWeakPhone()
  }

  private val _testRunning = MutableStateFlow(false)

  /** A Test Run is using the models, so the chat does not unload them while it looks idle. */
  val testRunning: StateFlow<Boolean> = _testRunning.asStateFlow()

  fun setTestRunning(running: Boolean) {
    _testRunning.value = running
  }

  /** Sets the Accelerator the Citizen chose in Answer Settings; it holds for whichever model runs. */
  private fun applyAcceleratorChoice(model: Model) {
    val accelerator =
      testAccelerator?.takeIf { it in model.backendSpec.accelerators }
        ?: chooseAccelerator(
          useGpu = dataStoreRepository.readUseGpu(),
          supported = model.backendSpec.accelerators,
        )
    model.configValues = model.configValues + (ConfigKeys.ACCELERATOR.label to accelerator.label)
  }

  fun updateConfigValuesUpdateTrigger() {
    _uiState.update { it.copy(configValuesUpdateTrigger = System.currentTimeMillis()) }
  }

  fun selectModel(model: Model) {
    if (_uiState.value.selectedModel.name != model.name) {
      _uiState.update { it.copy(selectedModel = model) }
    }
  }

  open fun downloadModel(
    task: Task?,
    model: Model,
    includeExtraDataFiles: Boolean = isDownloadOptionalComponentsEnabled(model.name),
  ) {
    // A failed or interrupted download resumes from its partial files instead of starting over.
    val previousStatus = uiState.value.modelDownloadStatus[model.name]?.status
    val resume =
      previousStatus == ModelDownloadStatusType.FAILED ||
        previousStatus == ModelDownloadStatusType.PARTIALLY_DOWNLOADED

    // Update status.
    setDownloadStatus(
      curModel = model,
      status = ModelDownloadStatus(status = ModelDownloadStatusType.IN_PROGRESS),
    )

    // Delete the model files first.
    if (!resume) {
      deleteModel(
        model = model,
        preserveOptionalComponentsState = true,
      )
    }

    val family = getModelFamily(model)
    val isExtraDataAlreadyDownloaded =
      family.any {
        uiState.value.extraDataDownloadStatus[it.name]?.status == ModelDownloadStatusType.SUCCEEDED
      } || family.any { isExtraDataPresentOnDisk(it, task?.id) }
    val actualIncludeExtraDataFiles = includeExtraDataFiles && !isExtraDataAlreadyDownloaded

    // Start to send download request.
    downloadRepository.downloadModel(
      task = task,
      model = model,
      includeExtraDataFiles = actualIncludeExtraDataFiles,
      onStatusUpdated = this::setDownloadStatus,
    )
  }

  fun cancelDownloadModel(model: Model) {
    downloadRepository.cancelDownloadModel(model)
    deleteModel(model = model)
  }

  private fun isExtraDataPresentOnDisk(model: Model, taskId: String? = null): Boolean {
    val extraFiles = model.downloadInfo.extraDataFiles(taskId)
    if (extraFiles.isEmpty()) return false
    val modelDir =
      File(model.getPath(context = context, fileName = PLACEHOLDER_FILENAME)).parentFile
        ?: File(model.getPath(context = context, fileName = PLACEHOLDER_FILENAME))
    if (!modelDir.exists()) return false

    return extraFiles.any { extraFile ->
      val directFile = File(modelDir, extraFile.downloadFileName)
      if (directFile.exists()) return@any true
      val nameFile = File(modelDir, extraFile.name)
      if (nameFile.exists()) return@any true
      val folderName = extraFile.downloadFileName.substringBeforeLast(".")
      val dirFile = File(modelDir, folderName)
      if (dirFile.exists()) return@any true
      false
    }
  }

  fun getModelFamily(model: Model, modelVariants: List<Model> = emptyList()): List<Model> {
    val rootName = model.hierarchy.parentModelName ?: model.name
    val allModels = (listOf(model) + modelVariants + getAllModels()).distinctBy { it.name }
    val family = allModels.filter {
      it.name == rootName || it.hierarchy.parentModelName == rootName
    }
    return family.ifEmpty { listOf(model) }
  }

  fun syncExtraDataAcrossFamily(model: Model, modelVariants: List<Model> = emptyList()) {
    val family = getModelFamily(model, modelVariants)
    val sourceModel = family.firstOrNull { isExtraDataPresentOnDisk(it) } ?: return
    val srcModelDir =
      File(sourceModel.getPath(context = context, fileName = PLACEHOLDER_FILENAME)).parentFile
        ?: File(sourceModel.getPath(context = context, fileName = PLACEHOLDER_FILENAME))
    if (!srcModelDir.exists()) return
    for (targetVariant in family) {
      if (
        targetVariant.name != sourceModel.name &&
          (uiState.value.modelDownloadStatus[targetVariant.name]?.status ==
            ModelDownloadStatusType.SUCCEEDED || targetVariant.name == model.name)
      ) {
        val destModelDir =
          File(targetVariant.getPath(context = context, fileName = PLACEHOLDER_FILENAME)).parentFile
            ?: File(targetVariant.getPath(context = context, fileName = PLACEHOLDER_FILENAME))
        if (srcModelDir.absolutePath != destModelDir.absolutePath) {
          if (!destModelDir.exists()) destModelDir.mkdirs()
          for (extraFile in sourceModel.downloadInfo.extraDataFiles) {
            val folderName = extraFile.downloadFileName.substringBeforeLast(".")
            val candidates =
              listOf(
                extraFile.downloadFileName,
                "${extraFile.downloadFileName}.$UNPACKED_FILE_EXT",
                folderName,
                extraFile.name,
              )
            for (candidate in candidates) {
              val srcFile = File(srcModelDir, candidate)
              val destFile = File(destModelDir, candidate)
              if (srcFile.exists() && !destFile.exists()) {
                try {
                  srcFile.copyRecursively(destFile, overwrite = false)
                } catch (e: Exception) {
                  Log.w(TAG, "Failed to sync extra data file $candidate: ${e.message}")
                }
              }
            }
          }
        }
      }
    }
  }

  fun setExtraDataDownloadStatus(curModel: Model, status: ModelDownloadStatus) {
    _uiState.update { currentState ->
      val curStatus = currentState.extraDataDownloadStatus.toMutableMap()
      curStatus[curModel.name] = status
      currentState.copy(extraDataDownloadStatus = curStatus)
    }
  }

  open fun downloadExtraDataFiles(
    task: Task?,
    model: Model,
    modelVariants: List<Model> = emptyList(),
  ) {
    val family = getModelFamily(model, modelVariants)
    for (m in family) {
      setDownloadOptionalComponents(m.name, true)
    }
    val downloadedModels = family.filter {
      uiState.value.modelDownloadStatus[it.name]?.status == ModelDownloadStatusType.SUCCEEDED
    }
    val targetModel = downloadedModels.firstOrNull() ?: model
    val extraFiles = targetModel.downloadInfo.extraDataFiles(task?.id)
    if (extraFiles.isEmpty()) return
    val totalBytes = extraFiles.sumOf { it.sizeInBytes }
    val initialStatus =
      ModelDownloadStatus(
        status = ModelDownloadStatusType.IN_PROGRESS,
        receivedBytes = 0L,
        totalBytes = totalBytes,
      )
    for (m in family) {
      setExtraDataDownloadStatus(curModel = m, status = initialStatus)
    }
    downloadRepository.downloadExtraDataFiles(
      task = task,
      model = targetModel,
      onStatusUpdated = { _, status ->
        if (status.status == ModelDownloadStatusType.SUCCEEDED) {
          syncExtraDataAcrossFamily(targetModel, family)
        }
        for (m in family) {
          setExtraDataDownloadStatus(m, status)
        }
      },
    )
  }

  fun cancelDownloadExtraDataFiles(model: Model, modelVariants: List<Model> = emptyList()) {
    val family = getModelFamily(model, modelVariants)
    for (m in family) {
      downloadRepository.cancelDownloadExtraDataFiles(m)
      val modelDir =
        File(m.getPath(context = context, fileName = PLACEHOLDER_FILENAME)).parentFile
          ?: File(m.getPath(context = context, fileName = PLACEHOLDER_FILENAME))
      if (modelDir.exists()) {
        for (extraFile in m.downloadInfo.extraDataFiles) {
          val tmpFile = File(modelDir, "${extraFile.downloadFileName}.$TMP_FILE_EXT")
          if (tmpFile.exists()) tmpFile.delete()
        }
      }
      setExtraDataDownloadStatus(
        curModel = m,
        status = ModelDownloadStatus(status = ModelDownloadStatusType.NOT_DOWNLOADED),
      )
    }
  }

  open fun deleteExtraDataFiles(
    model: Model,
    task: Task? = null,
    modelVariants: List<Model> = emptyList(),
    onComplete: (() -> Unit)? = null,
  ) {
    viewModelScope.launch(Dispatchers.IO) {
      deleteExtraDataFilesInternal(model, task, modelVariants)
      withContext(Dispatchers.Main) { onComplete?.invoke() }
    }
  }

  internal fun deleteExtraDataFilesInternal(
    model: Model,
    task: Task? = null,
    modelVariants: List<Model> = emptyList(),
  ) {
    val family = getModelFamily(model, modelVariants)
    for (m in family) {
      for (curTask in uiState.value.tasks) {
        if (task == null || curTask.id == task.id) {
          if (curTask.models.any { it.name == m.name }) {
            val customTask = getCustomTaskByTaskId(id = curTask.id)
            customTask?.onDeleteExtraDataFn(context = context, model = m)
          }
        }
      }

      val modelDir =
        File(m.getPath(context = context, fileName = PLACEHOLDER_FILENAME)).parentFile
          ?: File(m.getPath(context = context, fileName = PLACEHOLDER_FILENAME))
      if (modelDir.exists()) {
        val extraFiles = m.downloadInfo.extraDataFiles(task?.id)
        for (extraFile in extraFiles) {
          val directFile = File(modelDir, extraFile.downloadFileName)
          if (directFile.exists()) directFile.deleteRecursively()
          val tmpFile = File(modelDir, "${extraFile.downloadFileName}.$TMP_FILE_EXT")
          if (tmpFile.exists()) tmpFile.delete()
          val markerFile = File(modelDir, "${extraFile.downloadFileName}.$UNPACKED_FILE_EXT")
          if (markerFile.exists()) markerFile.delete()
          val folderName = extraFile.downloadFileName.substringBeforeLast(".")
          val dirFile = File(modelDir, folderName)
          if (dirFile.exists()) dirFile.deleteRecursively()
          val nameFile = File(modelDir, extraFile.name)
          if (nameFile.exists()) nameFile.deleteRecursively()
        }
      }

      setDownloadOptionalComponents(m.name, false)
      setExtraDataDownloadStatus(
        curModel = m,
        status = ModelDownloadStatus(status = ModelDownloadStatusType.NOT_DOWNLOADED),
      )
    }
  }

  fun deleteModel(
    model: Model,
    preserveOptionalComponentsState: Boolean = false,
  ) {
    for (curTask in uiState.value.tasks) {
      if (curTask.models.any { it.name == model.name }) {
        val customTask = getCustomTaskByTaskId(id = curTask.id)
        customTask?.onDeleteModelFn(context = context, model = model)
      }
    }

    val family = getModelFamily(model)
    val remainingDownloadedVariants = family.filter {
      it.name != model.name &&
        uiState.value.modelDownloadStatus[it.name]?.status == ModelDownloadStatusType.SUCCEEDED
    }

    if (remainingDownloadedVariants.isNotEmpty()) {
      val targetVariant = remainingDownloadedVariants.first()
      val srcModelDir =
        File(model.getPath(context = context, fileName = PLACEHOLDER_FILENAME)).parentFile
          ?: File(model.getPath(context = context, fileName = PLACEHOLDER_FILENAME))
      val destModelDir =
        File(targetVariant.getPath(context = context, fileName = PLACEHOLDER_FILENAME)).parentFile
          ?: File(targetVariant.getPath(context = context, fileName = PLACEHOLDER_FILENAME))
      if (srcModelDir.exists() && srcModelDir.absolutePath != destModelDir.absolutePath) {
        if (!destModelDir.exists()) destModelDir.mkdirs()
        for (extraFile in model.downloadInfo.extraDataFiles) {
          val folderName = extraFile.downloadFileName.substringBeforeLast(".")
          val candidates =
            listOf(
              extraFile.downloadFileName,
              "${extraFile.downloadFileName}.$UNPACKED_FILE_EXT",
              folderName,
              extraFile.name,
            )
          for (candidate in candidates) {
            val srcFile = File(srcModelDir, candidate)
            val destFile = File(destModelDir, candidate)
            if (srcFile.exists() && !destFile.exists()) {
              try {
                srcFile.copyRecursively(destFile, overwrite = false)
              } catch (e: Exception) {
                Log.w(TAG, "Failed to migrate extra data file $candidate: ${e.message}")
              }
            }
          }
        }
      }
    }

    deleteDirFromModelsDir(model.normalizedName)

    initializedBackends.remove(model.name)

    _uiState.update { currentState ->
      val curModelDownloadStatus = currentState.modelDownloadStatus.toMutableMap()
      curModelDownloadStatus[model.name] =
        ModelDownloadStatus(status = ModelDownloadStatusType.NOT_DOWNLOADED)
      val updatedDownloadOptionalComponents = currentState.downloadOptionalComponents.toMutableMap()
      val curExtraDownloadStatus = currentState.extraDataDownloadStatus.toMutableMap()
      if (!preserveOptionalComponentsState) {
        if (remainingDownloadedVariants.isEmpty()) {
          for (m in family) {
            updatedDownloadOptionalComponents.remove(m.name)
            curExtraDownloadStatus.remove(m.name)
          }
        } else {
          updatedDownloadOptionalComponents.remove(model.name)
          curExtraDownloadStatus.remove(model.name)
        }
      }
      currentState.copy(
        modelDownloadStatus = curModelDownloadStatus,
        downloadOptionalComponents = updatedDownloadOptionalComponents,
        extraDataDownloadStatus = curExtraDownloadStatus,
        tasks = currentState.tasks.toList(),
      )
    }
  }

  fun initializeModel(
    context: Context,
    task: Task,
    model: Model,
    force: Boolean = false,
    onDone: () -> Unit = {},
    onError: (String) -> Unit = {},
  ) {
    viewModelScope.launch {
      // A chat model downloaded before it came with the embedding model gets it now; card search
      // is prepared once it is there.
      if (
        model.downloadInfo.hasOptionalComponents(task.id) &&
          !isExtraDataPresentOnDisk(model, task.id) &&
          uiState.value.extraDataDownloadStatus[model.name]?.status !=
            ModelDownloadStatusType.IN_PROGRESS
      ) {
        downloadExtraDataFiles(task = task, model = model)
      }

      // Skip if initialized already.
      if (!force && model.initStatusFlow.value is Model.InitializationStatus.Initialized) {
        Log.d(TAG, "Model '${model.name}' has been initialized. Skipping.")
        onDone()
        return@launch
      }

      // Skip if initialization is in progress.
      if (model.initializing) {
        model.cleanUpAfterInit = false
        Log.d(TAG, "Model '${model.name}' is being initialized. Skipping.")
        return@launch
      }

      // Clean up.
      cleanupModel(context = context, task = task, model = model)

      applyAcceleratorChoice(model)

      // Start initialization.
      Log.d(TAG, "Initializing model '${model.name}'...")
      model.markInitializationStarted()

      val onDoneFn: (error: String) -> Unit = { error ->
        if (model.instance != null) {
          Log.d(TAG, "Model '${model.name}' initialized successfully")
          val backend = getModelCurrentAccelerator(model)
          initializedBackends.getOrPut(model.name) { ConcurrentHashMap.newKeySet() }.add(backend)

          if (model.cleanUpAfterInit) {
            model.markInitializationFailed(
              IllegalStateException("Model cleaned up after initialization")
            )
            Log.d(TAG, "Model '${model.name}' needs cleaning up after init.")
            cleanupModel(context = context, task = task, model = model)
          } else {
            model.markInitialized()
          }
          onDone()
        } else if (error.isNotEmpty()) {
          model.markInitializationFailed(error)
          Log.d(TAG, "Model '${model.name}' failed to initialize")
          onError(error)
        } else {
          model.markInitialized(null)
        }
      }

      // Call the model initialization function.
      val systemPrompt = SystemPromptHelper.getEffectiveSystemPrompt(systemPromptRepository, task)
      withContext(Dispatchers.IO) {
        getCustomTaskByTaskId(id = task.id)
          ?.initializeModelFn(
            context = context,
            coroutineScope = viewModelScope,
            model = model,
            systemInstruction = Contents.of(systemPrompt),
            onDone = onDoneFn,
          )
      }
    }
  }

  fun cleanupModel(
    context: Context,
    task: Task,
    model: Model,
    instanceToCleanUp: Any? = model.instance,
    onDone: () -> Unit = {},
  ) {
    if (instanceToCleanUp != null && instanceToCleanUp !== model.instance) {
      Log.d(TAG, "Stale cleanup request for ${model.name}. Aborting.")
      onDone()
      return
    }

    if (model.instance != null) {
      model.cleanUpAfterInit = false
      Log.d(TAG, "Cleaning up model '${model.name}'...")
      val onDoneFn: () -> Unit = {
        model.resetInitialization()
        Log.d(TAG, "Clean up model '${model.name}' done")
        onDone()
      }
      getCustomTaskByTaskId(id = task.id)
        ?.cleanUpModelFn(
          context = context,
          coroutineScope = viewModelScope,
          model = model,
          onDone = onDoneFn,
        )
    } else {
      // When model is being initialized and we are trying to clean it up at same time, we mark it
      // to clean up and it will be cleaned up after initialization is done.
      if (model.initializing) {
        Log.d(
          TAG,
          "Model '${model.name}' is still initializing.. Will clean up after it is done initializing",
        )
        model.cleanUpAfterInit = true
      }
      onDone()
    }
  }

  fun setDownloadStatus(curModel: Model, status: ModelDownloadStatus) {
    // Delete downloaded file if status is failed or not_downloaded.
    if (
      status.status == ModelDownloadStatusType.FAILED ||
        status.status == ModelDownloadStatusType.NOT_DOWNLOADED
    ) {
      deleteFileFromModelsDir(curModel.downloadInfo.downloadFileName)
    }

    if (status.status == ModelDownloadStatusType.SUCCEEDED) {
      syncExtraDataAcrossFamily(curModel)
      val family = getModelFamily(curModel)
      if (
        (isDownloadOptionalComponentsEnabled(curModel.name) &&
          curModel.downloadInfo.extraDataFiles.isNotEmpty()) ||
          family.any { isExtraDataPresentOnDisk(it) }
      ) {
        val succeededStatus = ModelDownloadStatus(status = ModelDownloadStatusType.SUCCEEDED)
        for (m in family) {
          setExtraDataDownloadStatus(curModel = m, status = succeededStatus)
        }
      }
    }

    _uiState.update { currentState ->
      val curModelDownloadStatus = currentState.modelDownloadStatus.toMutableMap()
      curModelDownloadStatus[curModel.name] = status
      currentState.copy(modelDownloadStatus = curModelDownloadStatus)
    }
  }

  fun readThemeOverride(): Theme {
    return dataStoreRepository.readTheme()
  }

  fun saveThemeOverride(theme: Theme) {
    dataStoreRepository.saveTheme(theme = theme)
  }

  private fun processPendingDownloads() {
    // Cancel all pending downloads for the retrieved models.
    downloadRepository.cancelAll {
      Log.d(TAG, "All workers are cancelled.")

      viewModelScope.launch(Dispatchers.Main) {
        val checkedModelNames = mutableSetOf<String>()
        for (task in uiState.value.tasks) {
          for (model in task.models) {
            if (checkedModelNames.contains(model.name)) {
              continue
            }

            // Start download for partially downloaded models.
            val downloadStatus = uiState.value.modelDownloadStatus[model.name]?.status
            if (downloadStatus == ModelDownloadStatusType.PARTIALLY_DOWNLOADED) {
              Log.d(TAG, "Sending a new download request for '${model.name}'")
              downloadRepository.downloadModel(
                task = task,
                model = model,
                onStatusUpdated = this@ModelManagerViewModel::setDownloadStatus,
              )
            }

            checkedModelNames.add(model.name)
          }
        }
      }
    }
  }

  fun loadModelAllowlist() {
    _uiState.update { it.copy(loadingModelAllowlist = true, loadingModelAllowlistError = "") }

    viewModelScope.launch(Dispatchers.IO) {
      try {
        // Clear existing allowlist models.
        _allowlistModels.clear()

        // The model list ships inside the APK; it is never fetched from the network.
        val modelAllowlist =
          context.assets.open(BUNDLED_MODEL_ALLOWLIST_ASSET).bufferedReader().use {
            parseModelAllowlist(it.readText())
          }
        Log.d(TAG, "Allowlist: $modelAllowlist")

        // Convert models in the allowlist.
        Log.d(
          TAG,
          "loadModelAllowlist: Converting models. Total models: ${modelAllowlist.models.size}",
        )
        val curTasks = getActiveCustomTasks().map { it.task }
        val nameToModel = mutableMapOf<String, Model>()
        for (allowedModel in modelAllowlist.models) {
          if (allowedModel.disabled == true) {
            continue
          }

          // Ignore the allowedModel if its accelerator is only npu and this device's soc is not in
          // its socToModelFiles.
          val accelerators = allowedModel.defaultConfig?.accelerators ?: ""
          val acceleratorList = accelerators.split(",").map { it.trim() }.filter { it.isNotEmpty() }
          if (acceleratorList.size == 1 && acceleratorList[0] == "npu") {
            val socToModelFiles = allowedModel.socToModelFiles
            if (socToModelFiles != null && !socToModelFiles.containsKey(SOC)) {
              Log.d(
                TAG,
                "Ignoring model '${allowedModel.name}' because it's NPU-only and not supported on SOC: $SOC",
              )
              continue
            }
          }

          val model = allowedModel.toModel()
          _allowlistModels.add(model)
          nameToModel.put(model.name, model)
          for (taskType in allowedModel.taskTypes) {
            curTasks.find { it.id == taskType }?.models?.add(model)
          }
        }

        // Find models from allowlist if a task's `modelNames` field is not empty.
        Log.d(TAG, "loadModelAllowlist: Processing task modelNames")
        for (task in curTasks) {
          if (task.modelNames.isNotEmpty()) {
            for (modelName in task.modelNames) {
              val model = nameToModel[modelName]
              if (model == null) {
                Log.w(TAG, "Model '$modelName' in task '${task.label}' not found in allowlist.")
                continue
              }
              Log.d(TAG, "Adding model '$modelName' to task '${task.label}' from modelNames.")
              task.models.add(model)
            }
          }
        }

        // Process all tasks.
        Log.d(TAG, "loadModelAllowlist: Processing tasks")
        processTasks()

        // Update UI state.
        Log.d(TAG, "loadModelAllowlist: Updating UI state")
        _uiState.update {
          createUiState()
            .copy(
              loadingModelAllowlist = false,
              tasks = curTasks,
            )
        }

        // Process pending downloads.
        Log.d(TAG, "loadModelAllowlist: Processing pending downloads")
        processPendingDownloads()
        Log.d(TAG, "loadModelAllowlist: Done")
      } catch (e: Exception) {
        Log.e(TAG, "Failed to load model allowlist", e)
        _uiState.update {
          it.copy(
            loadingModelAllowlist = false,
            loadingModelAllowlistError = e.message ?: e.javaClass.simpleName,
          )
        }
      }
    }
  }

  fun setAppInForeground(foreground: Boolean) {
    lifecycleProvider.isAppInForeground = foreground
  }

  private fun isModelPartiallyDownloaded(model: Model): Boolean {
    if (model.downloadInfo.localModelFilePathOverride.isNotEmpty()) {
      return false
    }

    // A model is partially downloaded when the tmp file of the model, or of a file downloaded
    // with it (the embedding model), exists: the app was closed during its download.
    val fileNames =
      listOf(model.downloadInfo.downloadFileName) +
        model.downloadInfo.extraDataFiles.map { it.downloadFileName }
    return fileNames.any {
      File(model.getPath(context = context, fileName = "$it.$TMP_FILE_EXT")).exists()
    }
  }

  private fun createEmptyUiState(): ModelManagerUiState {
    return ModelManagerUiState(
      tasks = listOf(),
      modelDownloadStatus = mapOf(),
    )
  }

  private fun createUiState(): ModelManagerUiState {
    val modelDownloadStatus: MutableMap<String, ModelDownloadStatus> = mutableMapOf()
    val extraDataDownloadStatus = _uiState.value.extraDataDownloadStatus.toMutableMap()
    val tasks: MutableMap<String, Task> = mutableMapOf()
    val checkedModelNames = mutableSetOf<String>()
    val checkedModels = mutableListOf<Model>()
    for (customTask in getActiveCustomTasks()) {
      val task = customTask.task
      tasks.put(key = task.id, value = task)
      for (model in task.models) {
        if (checkedModelNames.contains(model.name)) {
          continue
        }
        modelDownloadStatus[model.name] = getModelDownloadStatus(model = model)
        checkedModelNames.add(model.name)
        checkedModels.add(model)
      }
    }

    for (model in checkedModels) {
      if (
        extraDataDownloadStatus[model.name] == null &&
          getModelFamily(model).any { isExtraDataPresentOnDisk(it) }
      ) {
        extraDataDownloadStatus[model.name] =
          ModelDownloadStatus(status = ModelDownloadStatusType.SUCCEEDED)
      }
    }

    Log.d(TAG, "model download status: $modelDownloadStatus")
    return ModelManagerUiState(
      tasks = getActiveCustomTasks().map { it.task }.toList(),
      modelDownloadStatus = modelDownloadStatus,
      downloadOptionalComponents = _uiState.value.downloadOptionalComponents,
      extraDataDownloadStatus = extraDataDownloadStatus,
    )
  }

  /**
   * Retrieves the download status of a model.
   *
   * This function determines the download status of a given model by checking if it's fully
   * downloaded, partially downloaded, or not downloaded at all. It also retrieves the received and
   * total bytes for partially downloaded models.
   */
  fun getModelDownloadStatus(model: Model): ModelDownloadStatus {
    Log.d(TAG, "Checking model ${model.name} download status...")

    if (model.downloadInfo.localRelativeDirPathOverride.isNotEmpty()) {
      Log.d(TAG, "Model has localRelativeDirPathOverride set. Set status to SUCCEEDED")
      return ModelDownloadStatus(
        status = ModelDownloadStatusType.SUCCEEDED,
        receivedBytes = 0,
        totalBytes = 0,
      )
    }

    var status = ModelDownloadStatusType.NOT_DOWNLOADED
    var receivedBytes = 0L
    var totalBytes = 0L
    var isUpdatable = false
    var installedModelFile: ModelFile? = null

    // Partially downloaded.
    if (isModelPartiallyDownloaded(model = model)) {
      status = ModelDownloadStatusType.PARTIALLY_DOWNLOADED
      val tmpFilePath =
        model.getPath(
          context = context,
          fileName = "${model.downloadInfo.downloadFileName}.$TMP_FILE_EXT",
        )
      val tmpFile = File(tmpFilePath)
      receivedBytes = tmpFile.length()
      totalBytes = model.downloadInfo.totalBytes
      Log.d(TAG, "${model.name} is partially downloaded. $receivedBytes/$totalBytes")
    }
    // Fully downloaded (latest version).
    else if (checkIfModelDownloaded(model, model.downloadInfo.version)) {
      status = ModelDownloadStatusType.SUCCEEDED
      isUpdatable = false
      installedModelFile =
        ModelFile(
          fileName = model.downloadInfo.downloadFileName,
          commitHash = model.downloadInfo.version,
        )
      Log.d(TAG, "${model.name} has been downloaded.")
    }
    // Updatable version downloaded.
    else {
      val updatableMatch =
        model.downloadInfo.updatableModelFiles.firstOrNull { updatableFile ->
          updatableFile.commitHash.isNotEmpty() &&
            checkIfModelDownloaded(model, updatableFile.commitHash, updatableFile.fileName)
        }
      if (updatableMatch != null) {
        status = ModelDownloadStatusType.SUCCEEDED
        isUpdatable = true
        installedModelFile = updatableMatch
        Log.d(
          TAG,
          "${model.name} has been downloaded (updatable from ${updatableMatch.commitHash}).",
        )
      } else {
        Log.d(TAG, "${model.name} has not been downloaded.")
      }
    }

    return ModelDownloadStatus(
      status = status,
      receivedBytes = receivedBytes,
      totalBytes = totalBytes,
      isUpdatable = isUpdatable,
      installedModelFile = installedModelFile,
    )
  }

  private fun isFileInModelsDir(fileName: String): Boolean {
    val file = File(modelsDir, fileName)
    return file.exists()
  }

  private fun isFileInDataLocalTmpDir(fileName: String): Boolean {
    val file = File("/data/local/tmp", fileName)
    return file.exists()
  }

  private fun deleteFileFromModelsDir(fileName: String) {
    if (isFileInModelsDir(fileName)) {
      val file = File(modelsDir, fileName)
      file.delete()
    }
  }

  private fun deleteDirFromModelsDir(dir: String) {
    if (isFileInModelsDir(dir)) {
      val file = File(modelsDir, dir)
      file.deleteRecursively()
    }
  }

  fun isModelDownloaded(model: Model): Boolean {
    // First, check if the model with the current (latest) version has been downloaded.
    if (checkIfModelDownloaded(model, model.downloadInfo.version)) return true

    // If not, check if any updatable model file (previous version) has been downloaded.
    for (updatableFile in model.downloadInfo.updatableModelFiles) {
      if (updatableFile.commitHash.isEmpty()) continue
      if (checkIfModelDownloaded(model, updatableFile.commitHash, updatableFile.fileName)) {
        return true
      }
    }

    return false
  }

  private fun checkIfModelDownloaded(
    model: Model,
    version: String,
    fileName: String = model.downloadInfo.downloadFileName,
  ): Boolean {
    val modelRelativePath =
      listOf(model.normalizedName, version, fileName).joinToString(File.separator)
    val downloadedFileExists =
      fileName.isNotEmpty() &&
        ((model.downloadInfo.localModelFilePathOverride.isEmpty() &&
          isFileInModelsDir(modelRelativePath)) ||
          (model.downloadInfo.localModelFilePathOverride.isNotEmpty() &&
            File(model.downloadInfo.localModelFilePathOverride).exists()))

    val unzippedDirectoryExists =
      model.downloadInfo.isZip &&
        model.downloadInfo.unzipDir.isNotEmpty() &&
        isFileInModelsDir(
          listOf(model.normalizedName, version, model.downloadInfo.unzipDir)
            .joinToString(File.separator)
        )

    return downloadedFileExists || unzippedDirectoryExists
  }
}

/**
 * Returns the current accelerator for the given model.
 *
 * If the model does not have a current accelerator, returns the default accelerator for the model's
 * backend spec, and if that is not available, returns GPU.
 */
private fun getModelCurrentAccelerator(model: Model): Accelerator {
  return model.currentAccelerator ?: Accelerator.GPU
}
