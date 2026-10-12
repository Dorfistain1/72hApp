/*
 * Copyright 2026 The 72hApp Authors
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

package cz.app72h.asistent.ui.preparation

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import cz.app72h.asistent.core.PreparationPlan
import cz.app72h.asistent.core.missingSpace
import cz.app72h.asistent.core.planPreparation
import cz.app72h.asistent.data.Model
import cz.app72h.asistent.data.ModelDownloadStatusType
import cz.app72h.asistent.data.Task
import cz.app72h.asistent.data.downloadBytes
import cz.app72h.asistent.data.preparationModel
import cz.app72h.asistent.data.readDevice
import cz.app72h.asistent.ui.common.DownloadAndTryButton
import cz.app72h.asistent.ui.common.humanReadableSize
import cz.app72h.asistent.ui.common.chat.calculateDownloadProgress
import cz.app72h.asistent.ui.emergency.EmergencyNumbersButton
import cz.app72h.asistent.ui.modelmanager.ModelManagerViewModel
import cz.app72h.asistent.ui.text.AppText
import cz.app72h.asistent.ui.text.appText
import cz.app72h.asistent.ui.tips.TipsReaderScreen

/**
 * Preparation: shown until a chat model is on the phone. The phone's RAM and free storage pick the
 * model ([planPreparation]); one Download button fetches it with the embedding model. Weak phones
 * get the Tips reader instead of the Assistant. "Advanced" lets the Citizen pick another model.
 */
@Composable
fun PreparationScreen(task: Task, modelManagerViewModel: ModelManagerViewModel) {
  val context = LocalContext.current
  val uiState by modelManagerViewModel.uiState.collectAsState()
  // Read again whenever the Citizen comes back, e.g. after freeing storage in the settings.
  // The developer screen (dev only) may make the phone act as a weak one.
  val options = modelManagerViewModel.developerOptions
  var device by remember { mutableStateOf(options.device(readDevice(context))) }
  val lifecycleOwner = LocalLifecycleOwner.current
  LaunchedEffect(lifecycleOwner) {
    lifecycleOwner.repeatOnLifecycle(Lifecycle.State.RESUMED) {
      device = options.device(readDevice(context))
    }
  }

  val models = task.models
  val plan = planPreparation(device, models.mapNotNull { it.preparationModel() })
  val recommended = models.firstOrNull { it.name == plan.model?.name }
  var chosenName by rememberSaveable { mutableStateOf<String?>(null) }
  // A download already under way (e.g. resumed after the app was closed) stays the one shown.
  val inProgress = models.firstOrNull(uiState::isDownloadUnderway)
  val model = models.firstOrNull { it.name == chosenName } ?: inProgress ?: recommended
  var showAdvanced by rememberSaveable { mutableStateOf(false) }
  // A Tips-only phone reads Tips instead. "Advanced" there still offers the models; closing it goes
  // back to the Tips unless a download is under way.
  if (plan is PreparationPlan.TipsOnly && !showAdvanced && inProgress == null) {
    TipsReaderScreen(onAdvancedClicked = { showAdvanced = true })
    return
  }
  // A phone that gets the Assistant is offered "About Me" once Preparation is done, unless the
  // Citizen already wrote one or ticked a Need (Preparation runs again when every model has been
  // deleted).
  LaunchedEffect(Unit) {
    val repository = modelManagerViewModel.dataStoreRepository
    if (repository.readCitizenProfile().isEmpty) {
      repository.saveOfferAboutMeAfterPreparation(true)
    }
  }

  Surface(modifier = Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.surface) {
    Column(modifier = Modifier.safeDrawingPadding()) {
      // Above the scrolling content, so it never scrolls away.
      EmergencyNumbersButton(
        modifier = Modifier.fillMaxWidth().padding(start = 24.dp, end = 24.dp, top = 16.dp)
      )
      Column(
        modifier = Modifier.verticalScroll(rememberScrollState()).padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
      ) {
        Text(appText(AppText.PREPARATION_TITLE), style = MaterialTheme.typography.headlineSmall)

        if (plan is PreparationPlan.TipsOnly && model == null) {
          Text(appText(AppText.PREPARATION_TIPS_ONLY), style = MaterialTheme.typography.bodyLarge)
        } else if (model != null) {
          Text(appText(AppText.PREPARATION_INTRO), style = MaterialTheme.typography.bodyLarge)
          val status = uiState.modelDownloadStatus[model.name]
          val downloading = status?.status == ModelDownloadStatusType.IN_PROGRESS
          // A resumed download only needs room for what is still missing.
          val spaceToFree =
            missingSpace(
              model.downloadBytes - (status?.receivedBytes ?: 0L),
              device.freeStorageBytes,
            )
          Text(
            appText(AppText.PREPARATION_SIZE, "size" to model.downloadBytes.humanReadableSize()),
            style = MaterialTheme.typography.bodyLarge,
            fontWeight = FontWeight.SemiBold,
          )
          Text(appText(AppText.PREPARATION_WIFI), style = MaterialTheme.typography.bodyMedium)
          DownloadAndTryButton(
            task = task,
            model = model,
            enabled = true,
            downloadStatus = status?.status,
            downloadProgress = calculateDownloadProgress(status),
            modelManagerViewModel = modelManagerViewModel,
            onClicked = {},
            canShowTryIt = false,
            modifierWhenExpanded = Modifier.fillMaxWidth(),
            canStartDownload = {
              // Read again at the tap: the storage may have changed since the screen was shown.
              device = options.device(readDevice(context))
              missingSpace(
                model.downloadBytes - (status?.receivedBytes ?: 0L),
                device.freeStorageBytes,
              ) == 0L
            },
          )
          if (!downloading && spaceToFree > 0L) {
            ErrorText(
              appText(
                AppText.PREPARATION_NOT_ENOUGH_SPACE,
                "size" to spaceToFree.humanReadableSize(),
              )
            )
          } else if (status?.status == ModelDownloadStatusType.FAILED) {
            ErrorText(appText(AppText.PREPARATION_FAILED))
          } else if (downloading) {
            Text(
              appText(AppText.DOWNLOAD_BACKGROUND_NOTICE),
              style = MaterialTheme.typography.bodyMedium,
            )
          }
        }

        Text(
          appText(AppText.PREPARATION_NOTICE),
          style = MaterialTheme.typography.bodyMedium,
          color = MaterialTheme.colorScheme.onSurfaceVariant,
        )

        TextButton(onClick = { showAdvanced = !showAdvanced }) {
          Text(appText(AppText.PREPARATION_ADVANCED))
        }
        if (showAdvanced) {
          for (candidate in models) {
            ModelChoice(
              model = candidate,
              selected = candidate.name == model?.name,
              recommended = candidate.name == recommended?.name,
              enabled = inProgress == null,
              onClick = { chosenName = candidate.name },
            )
          }
        }
      }
    }
  }
}

@Composable
private fun ModelChoice(
  model: Model,
  selected: Boolean,
  recommended: Boolean,
  enabled: Boolean,
  onClick: () -> Unit,
) {
  Row(
    modifier =
      Modifier.fillMaxWidth()
        .selectable(selected = selected, enabled = enabled, role = Role.RadioButton, onClick = onClick)
        .padding(vertical = 4.dp),
    verticalAlignment = Alignment.CenterVertically,
  ) {
    RadioButton(selected = selected, onClick = null, enabled = enabled)
    Column(modifier = Modifier.padding(start = 12.dp)) {
      Text(model.name, style = MaterialTheme.typography.titleSmall)
      Text(
        appText(
          AppText.PREPARATION_MODEL_ITEM,
          "size" to model.downloadBytes.humanReadableSize(),
          "ram" to (model.tier?.minRamGb ?: model.minDeviceMemoryInGb ?: 0),
        ),
        style = MaterialTheme.typography.bodySmall,
      )
      if (recommended) {
        Text(
          appText(AppText.PREPARATION_RECOMMENDED),
          style = MaterialTheme.typography.bodySmall,
          color = MaterialTheme.colorScheme.primary,
        )
      }
    }
  }
}

@Composable
private fun ErrorText(text: String) {
  Text(text, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error)
}
