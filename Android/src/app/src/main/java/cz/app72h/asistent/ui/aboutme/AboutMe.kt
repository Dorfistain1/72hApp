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

package cz.app72h.asistent.ui.aboutme

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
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
import cz.app72h.asistent.core.CITIZEN_PROFILE_MAX_LENGTH
import cz.app72h.asistent.core.CitizenProfile
import cz.app72h.asistent.data.DataStoreRepository
import cz.app72h.asistent.ui.text.AppText
import cz.app72h.asistent.ui.text.appText

/**
 * The Citizen Profile editor: one text box capped at [CITIZEN_PROFILE_MAX_LENGTH] chars with a
 * counter, the note that the text never leaves the phone, and the switch that puts it into the
 * Assistant's prompt. Filling an empty box switches it on ([CitizenProfile.edited]).
 */
@Composable
fun AboutMeEditor(profile: CitizenProfile, onProfileChanged: (CitizenProfile) -> Unit) {
  Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
    Text(appText(AppText.ABOUT_ME_INTRO), style = MaterialTheme.typography.bodyMedium)
    OutlinedTextField(
      value = profile.text,
      onValueChange = { onProfileChanged(profile.edited(it)) },
      modifier = Modifier.fillMaxWidth().heightIn(min = 120.dp),
      placeholder = { Text(appText(AppText.ABOUT_ME_PLACEHOLDER)) },
      supportingText = {
        Text(
          appText(
            AppText.ABOUT_ME_COUNTER,
            "count" to profile.text.length,
            "max" to CITIZEN_PROFILE_MAX_LENGTH,
          ),
          modifier = Modifier.fillMaxWidth(),
          style = MaterialTheme.typography.bodySmall,
        )
      },
    )
    Text(
      appText(AppText.ABOUT_ME_PRIVACY),
      style = MaterialTheme.typography.bodySmall,
      color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
    // With nothing written there is nothing to switch on.
    val canSwitch = profile.text.isNotBlank()
    Row(
      modifier =
        Modifier.fillMaxWidth()
          .toggleable(
            value = profile.enabled,
            enabled = canSwitch,
            role = Role.Switch,
            onValueChange = { onProfileChanged(profile.copy(enabled = it)) },
          ),
      verticalAlignment = Alignment.CenterVertically,
    ) {
      Text(
        appText(AppText.ABOUT_ME_USE),
        modifier = Modifier.weight(1f).padding(end = 16.dp),
        style = MaterialTheme.typography.titleSmall,
      )
      // The whole row toggles, so the switch itself takes no clicks.
      Switch(checked = profile.enabled && canSwitch, onCheckedChange = null, enabled = canSwitch)
    }
  }
}

/** "About Me" from the answer settings. The profile is saved when the dialog closes. */
@Composable
fun AboutMeDialog(dataStoreRepository: DataStoreRepository, onDismissed: () -> Unit) {
  var profile by remember { mutableStateOf(dataStoreRepository.readCitizenProfile()) }
  val close = {
    dataStoreRepository.saveCitizenProfile(profile)
    onDismissed()
  }
  AlertDialog(
    onDismissRequest = close,
    title = { Text(appText(AppText.ABOUT_ME_TITLE)) },
    text = {
      Column(modifier = Modifier.verticalScroll(rememberScrollState())) {
        AboutMeEditor(profile = profile, onProfileChanged = { profile = it })
      }
    },
    confirmButton = { TextButton(onClick = close) { Text(appText(AppText.COMMON_CLOSE)) } },
  )
}

/**
 * The optional "About Me" step at the end of Preparation, before the chat opens. Skip leaves the
 * profile as it was; either way the step is not offered again.
 */
@Composable
fun AboutMeStepScreen(dataStoreRepository: DataStoreRepository, onDone: () -> Unit) {
  var profile by remember { mutableStateOf(dataStoreRepository.readCitizenProfile()) }
  fun finish(save: Boolean) {
    if (save) dataStoreRepository.saveCitizenProfile(profile)
    dataStoreRepository.saveOfferAboutMeAfterPreparation(false)
    onDone()
  }
  Surface(modifier = Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.surface) {
    Column(
      modifier = Modifier.safeDrawingPadding().verticalScroll(rememberScrollState()).padding(24.dp),
      verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
      Text(appText(AppText.ABOUT_ME_TITLE), style = MaterialTheme.typography.headlineSmall)
      AboutMeEditor(profile = profile, onProfileChanged = { profile = it })
      Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End),
      ) {
        TextButton(onClick = { finish(save = false) }) { Text(appText(AppText.ABOUT_ME_SKIP)) }
        Button(onClick = { finish(save = true) }) { Text(appText(AppText.ABOUT_ME_CONTINUE)) }
      }
    }
  }
}
