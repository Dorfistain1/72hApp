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

package cz.app72h.asistent.ui.common

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.toggleable
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import cz.app72h.asistent.data.DataStoreRepository
import cz.app72h.asistent.ui.aboutme.AboutMeDialog
import cz.app72h.asistent.ui.text.AppText
import cz.app72h.asistent.ui.text.appText

/**
 * Lets the Citizen switch Guesses on, answer shortening off and the GPU on, each saved at once, and
 * opens "About Me" (the Citizen Profile). A changed Accelerator calls [onAcceleratorChanged] so the
 * model reloads on it; while [canChangeAccelerator] is false, the GPU switch is greyed out.
 */
@Composable
fun AnswerSettingsDialog(
  dataStoreRepository: DataStoreRepository,
  canChangeAccelerator: Boolean,
  onAcceleratorChanged: () -> Unit,
  onDismissed: () -> Unit,
) {
  var allowGuesses by remember { mutableStateOf(dataStoreRepository.readAllowGuesses()) }
  var shortenAnswers by remember { mutableStateOf(dataStoreRepository.readShortenAnswers()) }
  var useGpu by remember { mutableStateOf(dataStoreRepository.readUseGpu()) }
  var showAboutMe by remember { mutableStateOf(false) }
  if (showAboutMe) {
    AboutMeDialog(dataStoreRepository = dataStoreRepository, onDismissed = { showAboutMe = false })
    return
  }

  AlertDialog(
    onDismissRequest = onDismissed,
    title = { Text(appText(AppText.ANSWER_SETTINGS_TITLE)) },
    text = {
      Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
        SettingSwitch(
          label = AppText.ANSWER_SETTINGS_ALLOW_GUESSES,
          description = AppText.ANSWER_SETTINGS_ALLOW_GUESSES_DESCRIPTION,
          checked = allowGuesses,
          onCheckedChange = {
            allowGuesses = it
            dataStoreRepository.saveAllowGuesses(it)
          },
        )
        SettingSwitch(
          label = AppText.ANSWER_SETTINGS_SHORTEN_ANSWERS,
          description = AppText.ANSWER_SETTINGS_SHORTEN_ANSWERS_DESCRIPTION,
          checked = shortenAnswers,
          onCheckedChange = {
            shortenAnswers = it
            dataStoreRepository.saveShortenAnswers(it)
          },
        )
        SettingSwitch(
          label = AppText.ANSWER_SETTINGS_USE_GPU,
          description = AppText.ANSWER_SETTINGS_USE_GPU_DESCRIPTION,
          checked = useGpu,
          enabled = canChangeAccelerator,
          onCheckedChange = {
            useGpu = it
            dataStoreRepository.saveUseGpu(it)
            onAcceleratorChanged()
          },
        )
        Column(modifier = Modifier.fillMaxWidth().clickable { showAboutMe = true }) {
          Text(appText(AppText.ABOUT_ME_TITLE), style = MaterialTheme.typography.titleSmall)
          Text(
            appText(AppText.ABOUT_ME_SETTINGS_DESCRIPTION),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
          )
        }
      }
    },
    confirmButton = {
      TextButton(onClick = onDismissed) { Text(appText(AppText.COMMON_CLOSE)) }
    },
  )
}

@Composable
private fun SettingSwitch(
  label: AppText,
  description: AppText,
  checked: Boolean,
  onCheckedChange: (Boolean) -> Unit,
  enabled: Boolean = true,
) {
  Row(
    modifier =
      Modifier.fillMaxWidth()
        .toggleable(
          value = checked,
          enabled = enabled,
          role = Role.Switch,
          onValueChange = onCheckedChange,
        ),
    verticalAlignment = Alignment.CenterVertically,
  ) {
    Column(modifier = Modifier.weight(1f).padding(end = 16.dp)) {
      Text(appText(label), style = MaterialTheme.typography.titleSmall)
      Text(
        appText(description),
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
      )
    }
    // The whole row toggles, so the switch itself takes no clicks.
    Switch(checked = checked, onCheckedChange = null, enabled = enabled)
  }
}
