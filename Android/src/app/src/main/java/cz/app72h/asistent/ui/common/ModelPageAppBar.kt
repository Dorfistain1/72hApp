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

package cz.app72h.asistent.ui.common

import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AddComment
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.Translate
import androidx.compose.material3.CenterAlignedTopAppBar
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.vectorResource
import androidx.compose.ui.unit.dp
import cz.app72h.asistent.core.HiddenTaps
import cz.app72h.asistent.data.Model
import cz.app72h.asistent.data.ModelDownloadStatusType
import cz.app72h.asistent.data.Task
import cz.app72h.asistent.ui.developer.DEVELOPER_SCREEN_TAPS
import cz.app72h.asistent.ui.developer.DEVELOPER_SCREEN_TAP_GAP_MS
import cz.app72h.asistent.ui.developer.developerScreen
import cz.app72h.asistent.ui.emergency.EmergencyNumbersIconButton
import cz.app72h.asistent.ui.knowledgecard.LocalKnowledgeBaseRepository
import cz.app72h.asistent.ui.modelmanager.ModelManagerViewModel
import cz.app72h.asistent.ui.sync.ReleaseUpdateBadge
import cz.app72h.asistent.ui.sync.draftSync
import cz.app72h.asistent.ui.text.AppText
import cz.app72h.asistent.ui.text.appText

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ModelPageAppBar(
  task: Task,
  model: Model,
  modelManagerViewModel: ModelManagerViewModel,
  onModelSelected: (prev: Model, cur: Model) -> Unit,
  inProgress: Boolean,
  modelPreparing: Boolean,
  modifier: Modifier = Modifier,
  hideModelSelector: Boolean = false,
  useThemeColor: Boolean = false,
  /** Shows the "New conversation" button when set. */
  onNewConversationClicked: (() -> Unit)? = null,
  shouldShowAnswerSettingsButton: Boolean = false,
) {
  var showLanguagePicker by remember { mutableStateOf(false) }
  val knowledgeBaseRepository = LocalKnowledgeBaseRepository.current
  var showAnswerSettingsDialog by remember { mutableStateOf(false) }
  val devScreen = developerScreen
  var showDeveloperScreen by remember { mutableStateOf(false) }
  val hiddenTaps = remember {
    HiddenTaps(required = DEVELOPER_SCREEN_TAPS, maxGapMs = DEVELOPER_SCREEN_TAP_GAP_MS)
  }
  val modelManagerUiState by modelManagerViewModel.uiState.collectAsState()
  val context = LocalContext.current
  val curDownloadStatus = modelManagerUiState.modelDownloadStatus[model.name]
  val initStatus by model.initStatusFlow.collectAsState()
  val isModelInitializing = initStatus is Model.InitializationStatus.Initializing

  CenterAlignedTopAppBar(
    title = {
      Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(4.dp),
      ) {
        // Task type. In the dev build, tapping it quickly DEVELOPER_SCREEN_TAPS times opens the
        // hidden developer screen; in prod there is nothing to open.
        val titleModifier =
          if (devScreen == null) Modifier
          else
            Modifier.pointerInput(Unit) {
              detectTapGestures {
                if (hiddenTaps.tap(System.currentTimeMillis())) showDeveloperScreen = true
              }
            }
        Row(
          modifier = titleModifier,
          verticalAlignment = Alignment.CenterVertically,
          horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
          val tintColor =
            if (useThemeColor) MaterialTheme.colorScheme.onSurface
            else getTaskIconColor(task = task)
          val icon = task.icon ?: task.iconVectorResourceId?.let { ImageVector.vectorResource(it) }
          if (icon != null) {
            Icon(icon, tint = tintColor, modifier = Modifier.size(24.dp), contentDescription = null)
          }
          Text(
            appText(task.labelText),
            style = MaterialTheme.typography.titleMedium,
            color = tintColor,
          )
        }

        // Model chips pager.
        if (!hideModelSelector) {
          val enableModelPickerChip = !isModelInitializing && !inProgress
          ModelPickerChip(
            enabled = enableModelPickerChip,
            task = task,
            initialModel = model,
            modelManagerViewModel = modelManagerViewModel,
            onModelSelected = onModelSelected,
          )
        }
      }
    },
    modifier = modifier,
    // The emergency numbers, always there. (The system back gesture still leaves the app.)
    navigationIcon = { EmergencyNumbersIconButton() },
    // No gear for the model's settings: the Accelerator is in Answer Settings.
    actions = {
      val downloadSucceeded = curDownloadStatus?.status == ModelDownloadStatusType.SUCCEEDED
      Box(modifier = Modifier.size(42.dp), contentAlignment = Alignment.Center) {
        if (downloadSucceeded && onNewConversationClicked != null) {
          // Not tied to the model being loaded: it may have been unloaded while idle.
          val enableNewConversationButton = !isModelInitializing && !modelPreparing && !inProgress
          IconButton(
            onClick = onNewConversationClicked,
            enabled = enableNewConversationButton,
            modifier = Modifier.alpha(if (!enableNewConversationButton) 0.5f else 1f),
          ) {
            Icon(
              imageVector = Icons.Rounded.AddComment,
              contentDescription = appText(AppText.CHAT_NEW_CONVERSATION),
              tint = MaterialTheme.colorScheme.onSurface,
              modifier = Modifier.size(20.dp),
            )
          }
        }
      }
      if (knowledgeBaseRepository != null) {
        // dev only: Sync the Draft.
        draftSync?.Button(knowledgeBaseRepository)
        // prod only: a postponed Release.
        ReleaseUpdateBadge(knowledgeBaseRepository)
        IconButton(onClick = { showLanguagePicker = true }) {
          Icon(
            imageVector = Icons.Rounded.Translate,
            contentDescription = appText(AppText.LANGUAGE_CD_ICON),
            tint = MaterialTheme.colorScheme.onSurface,
            modifier = Modifier.size(20.dp),
          )
        }
      }
      // Rightmost.
      if (shouldShowAnswerSettingsButton) {
        IconButton(onClick = { showAnswerSettingsDialog = true }) {
          Icon(
            imageVector = Icons.Rounded.Settings,
            contentDescription = appText(AppText.A11Y_ANSWER_SETTINGS),
            tint = MaterialTheme.colorScheme.onSurface,
            modifier = Modifier.size(20.dp),
          )
        }
      }
    },
  )

  if (devScreen != null && showDeveloperScreen) {
    devScreen.Show(
      task = task,
      currentModel = model,
      modelManagerViewModel = modelManagerViewModel,
      // Like the model picker: no switching while a model loads or an answer is generated.
      canChooseModel = !isModelInitializing && !inProgress,
      onModelChosen = { chosen -> if (chosen.name != model.name) onModelSelected(model, chosen) },
      onDismissed = { showDeveloperScreen = false },
    )
  }

  if (showLanguagePicker && knowledgeBaseRepository != null) {
    LanguagePickerDialog(
      repository = knowledgeBaseRepository,
      onDismissed = { showLanguagePicker = false },
    )
  }

  if (showAnswerSettingsDialog) {
    val downloadSucceeded = curDownloadStatus?.status == ModelDownloadStatusType.SUCCEEDED
    AnswerSettingsDialog(
      dataStoreRepository = modelManagerViewModel.dataStoreRepository,
      // Like the model picker: no reloading while a model loads or an answer is generated.
      canChangeAccelerator = !isModelInitializing && !modelPreparing && !inProgress,
      onAcceleratorChanged = {
        // Reloads the model on the new Accelerator.
        if (downloadSucceeded) {
          modelManagerViewModel.initializeModel(
            context = context,
            task = task,
            model = model,
            force = true,
          )
        }
      },
      onDismissed = { showAnswerSettingsDialog = false },
    )
  }
}
