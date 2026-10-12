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

package cz.app72h.asistent.ui.navigation

import android.app.Activity
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.navigation.NavHostController
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import cz.app72h.asistent.customtasks.common.CustomTaskDataForBuiltinTask
import cz.app72h.asistent.data.BuiltInTaskId
import cz.app72h.asistent.data.pickStartModel
import cz.app72h.asistent.data.readDevice
import cz.app72h.asistent.ui.aboutme.AboutMeStepScreen
import cz.app72h.asistent.ui.developer.developerScreen
import cz.app72h.asistent.ui.emergency.EmergencyNumbersButton
import cz.app72h.asistent.ui.modelmanager.ModelManagerViewModel
import cz.app72h.asistent.ui.preparation.PreparationScreen
import cz.app72h.asistent.ui.text.AppText
import cz.app72h.asistent.ui.text.appText

private const val ROUTE_CHAT = "chat"

/** Navigation routes. The app opens straight into the chat; there is no task picker. */
@Composable
fun GalleryNavHost(
  navController: NavHostController,
  modifier: Modifier = Modifier,
  modelManagerViewModel: ModelManagerViewModel,
) {
  val lifecycleOwner = LocalLifecycleOwner.current

  // Track whether app is in foreground.
  DisposableEffect(lifecycleOwner) {
    val observer = LifecycleEventObserver { _, event ->
      when (event) {
        Lifecycle.Event.ON_START,
        Lifecycle.Event.ON_RESUME -> modelManagerViewModel.setAppInForeground(foreground = true)
        Lifecycle.Event.ON_STOP,
        Lifecycle.Event.ON_PAUSE -> modelManagerViewModel.setAppInForeground(foreground = false)
        else -> {}
      }
    }
    lifecycleOwner.lifecycle.addObserver(observer)
    onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
  }

  NavHost(navController = navController, startDestination = ROUTE_CHAT, modifier = modifier) {
    composable(route = ROUTE_CHAT) { ChatDestination(modelManagerViewModel = modelManagerViewModel) }
  }
}

@Composable
private fun ChatDestination(modelManagerViewModel: ModelManagerViewModel) {
  val context = LocalContext.current
  val activity = context as? Activity
  val uiState by modelManagerViewModel.uiState.collectAsState()
  if (uiState.loadingModelAllowlist) {
    return
  }

  val chatTask = modelManagerViewModel.getCustomTaskByTaskId(id = BuiltInTaskId.LLM_CHAT)
  // dev only: the developer screen can make the phone act as one too weak for the Assistant, with
  // no model downloaded, so the Tips-only tier is checked on any phone. No model is deleted.
  val simulatesWeakPhone by modelManagerViewModel.simulatesWeakPhone.collectAsState()
  // Preparation until a chat model is on the phone.
  if (chatTask != null && (simulatesWeakPhone || chatTask.task.models.none(uiState::isDownloaded))) {
    // The bar sits below the screen, not over it, so it hides nothing.
    Column(modifier = Modifier.fillMaxSize()) {
      Box(modifier = Modifier.weight(1f)) {
        PreparationScreen(task = chatTask.task, modelManagerViewModel = modelManagerViewModel)
      }
      if (simulatesWeakPhone) {
        developerScreen?.WeakPhoneBar(
          onSwitchOff = { modelManagerViewModel.simulateWeakPhone(false) },
          modifier = Modifier,
        )
      }
    }
    return
  }
  // The optional "About Me" step right after Preparation (never on a Tips-only phone).
  var offerAboutMe by remember {
    mutableStateOf(modelManagerViewModel.dataStoreRepository.readOfferAboutMeAfterPreparation())
  }
  if (offerAboutMe) {
    AboutMeStepScreen(
      // Every chat model comes with the embedding model that matches the Needs.
      model = chatTask?.task?.models?.firstOrNull(uiState::isDownloaded),
      onDone = { offerAboutMe = false },
    )
    return
  }
  // The model chosen on the developer screen (dev build only), read once rather than on every
  // download progress update.
  val developerModel =
    remember(chatTask) {
      chatTask?.let { customTask ->
        modelManagerViewModel.developerOptions.preferredModel(customTask.task.models.map { it.name })
      }
    }
  val ramGb = remember { modelManagerViewModel.developerOptions.device(readDevice(context)).ramGb }
  // Tasks get their models once the bundled model list has been loaded.
  val startModel =
    chatTask?.let { customTask ->
      pickStartModel(
        models = customTask.task.models,
        isDownloaded = uiState::isDownloaded,
        ramGb = ramGb,
        preferred = developerModel,
      )
    }
  if (chatTask == null || startModel == null) {
    ModelListError(details = uiState.loadingModelAllowlistError)
    return
  }

  // Select the start model once; afterwards the Citizen's own choice in the model picker wins.
  LaunchedEffect(Unit) { modelManagerViewModel.selectModel(startModel) }
  chatTask.MainScreen(
    data =
      CustomTaskDataForBuiltinTask(
        modelManagerViewModel = modelManagerViewModel,
        onNavUp = { activity?.finish() },
      )
  )
}

/** Shown when the bundled model list could not be loaded, so the screen is never left blank. */
@Composable
private fun ModelListError(details: String) {
  Box(modifier = Modifier.fillMaxSize().safeDrawingPadding().padding(32.dp)) {
    EmergencyNumbersButton(modifier = Modifier.fillMaxWidth().align(Alignment.TopCenter))
    Text(
      text = appText(AppText.APP_MODEL_LIST_LOAD_FAILED, "details" to details),
      style = MaterialTheme.typography.bodyLarge,
      textAlign = TextAlign.Center,
      modifier = Modifier.align(Alignment.Center),
    )
  }
}
