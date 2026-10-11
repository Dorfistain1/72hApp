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
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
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
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import cz.app72h.asistent.core.CITIZEN_PROFILE_MAX_LENGTH
import cz.app72h.asistent.core.CitizenProfile
import cz.app72h.asistent.data.Model
import cz.app72h.asistent.ui.text.AppText
import cz.app72h.asistent.ui.text.appText
import kotlinx.coroutines.launch

/**
 * The Citizen Profile editor: one text box capped at [CITIZEN_PROFILE_MAX_LENGTH] chars with a
 * counter, "My needs" as a tick list of every Need of the Knowledge Base, the note that both never
 * leave the phone, and the one switch that gives both to the Assistant. Filling an empty profile
 * switches it on ([CitizenProfile.edited], [CitizenProfile.withNeed]). [matched] shows the note
 * that saving ticked Needs the text suggests, for the Citizen to check.
 */
@Composable
fun AboutMeEditor(
  profile: CitizenProfile,
  needs: List<ShownNeed>,
  matched: Boolean,
  onProfileChanged: (CitizenProfile) -> Unit,
  enabled: Boolean = true,
) {
  Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
    Text(appText(AppText.ABOUT_ME_INTRO), style = MaterialTheme.typography.bodyMedium)
    OutlinedTextField(
      value = profile.text,
      onValueChange = { onProfileChanged(profile.edited(it)) },
      enabled = enabled,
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
    if (needs.isNotEmpty()) {
      Text(appText(AppText.ABOUT_ME_NEEDS), style = MaterialTheme.typography.titleSmall)
      Text(appText(AppText.ABOUT_ME_NEEDS_INTRO), style = MaterialTheme.typography.bodySmall)
      if (matched) {
        Text(
          appText(AppText.ABOUT_ME_NEEDS_MATCHED),
          style = MaterialTheme.typography.bodySmall,
          color = MaterialTheme.colorScheme.primary,
        )
      }
      Column {
        for (need in needs) {
          val ticked = need.id in profile.needIds
          Row(
            modifier =
              Modifier.fillMaxWidth()
                .toggleable(
                  value = ticked,
                  enabled = enabled,
                  role = Role.Checkbox,
                  onValueChange = { onProfileChanged(profile.withNeed(need.id, it)) },
                ),
            verticalAlignment = Alignment.CenterVertically,
          ) {
            // The whole row toggles, so the box itself takes no clicks.
            Checkbox(checked = ticked, onCheckedChange = null, enabled = enabled)
            Text(
              need.name,
              modifier = Modifier.padding(start = 8.dp),
              style = MaterialTheme.typography.bodyMedium,
            )
          }
        }
      }
    }
    Text(
      appText(AppText.ABOUT_ME_PRIVACY),
      style = MaterialTheme.typography.bodySmall,
      color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
    // With nothing written or ticked there is nothing to switch on.
    val canSwitch = enabled && !profile.isEmpty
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
      Switch(
        checked = profile.enabled && !profile.isEmpty,
        onCheckedChange = null,
        enabled = canSwitch,
      )
    }
  }
}

/**
 * The editor's state. Leaving it matches a new text against the Needs first ([matchNew]); when that
 * ticks Needs the Citizen had not ticked, the editor stays open with them and the note, so the
 * Citizen sees and checks them before leaving again.
 */
private class AboutMeState(private val viewModel: AboutMeViewModel) {
  var profile by mutableStateOf(viewModel.read())
  val needs = viewModel.needs()
  var matched by mutableStateOf(false)
  var matching by mutableStateOf(false)

  /** Matches the text when it is new; true when that ticked Needs the Citizen had not ticked. */
  suspend fun matchNew(model: Model?): Boolean {
    matching = true
    val before = profile
    try {
      profile = viewModel.match(before, model)
    } finally {
      matching = false
    }
    val newlyTicked = (profile.needIds - before.needIds).isNotEmpty()
    if (newlyTicked) matched = true
    return newlyTicked
  }
}

@Composable
private fun rememberAboutMeState(viewModel: AboutMeViewModel): AboutMeState =
  remember(viewModel) { AboutMeState(viewModel) }

/**
 * "About Me" from the answer settings or the Tips reader. The profile is saved when the dialog
 * closes, after matching it against the Needs with the embedding model that came with [model]:
 * null on a Tips-only phone, which has none.
 */
@Composable
fun AboutMeDialog(
  model: Model?,
  onDismissed: () -> Unit,
  viewModel: AboutMeViewModel = hiltViewModel(),
) {
  val state = rememberAboutMeState(viewModel)
  val scope = rememberCoroutineScope()
  val close: () -> Unit = {
    if (!state.matching) {
      scope.launch {
        // Saved before matching too, so an edit is never lost.
        viewModel.save(state.profile)
        val newlyTicked = state.matchNew(model)
        viewModel.save(state.profile)
        if (!newlyTicked) onDismissed()
      }
    }
  }
  AlertDialog(
    onDismissRequest = close,
    title = { Text(appText(AppText.ABOUT_ME_TITLE)) },
    text = {
      Column(modifier = Modifier.verticalScroll(rememberScrollState())) {
        AboutMeEditor(
          profile = state.profile,
          needs = state.needs,
          matched = state.matched,
          onProfileChanged = { state.profile = it },
          enabled = !state.matching,
        )
      }
    },
    confirmButton = {
      if (state.matching) CircularProgressIndicator(modifier = Modifier.size(24.dp))
      else TextButton(onClick = close) { Text(appText(AppText.COMMON_CLOSE)) }
    },
  )
}

/**
 * The optional "About Me" step at the end of Preparation, before the chat opens, with the
 * downloaded [model]. Skip leaves the profile as it was; either way the step is not offered again.
 */
@Composable
fun AboutMeStepScreen(
  model: Model?,
  onDone: () -> Unit,
  viewModel: AboutMeViewModel = hiltViewModel(),
) {
  val state = rememberAboutMeState(viewModel)
  val scope = rememberCoroutineScope()
  val finish: () -> Unit = {
    viewModel.stopOfferingAfterPreparation()
    onDone()
  }
  Surface(modifier = Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.surface) {
    Column(
      modifier = Modifier.safeDrawingPadding().verticalScroll(rememberScrollState()).padding(24.dp),
      verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
      Text(appText(AppText.ABOUT_ME_TITLE), style = MaterialTheme.typography.headlineSmall)
      AboutMeEditor(
        profile = state.profile,
        needs = state.needs,
        matched = state.matched,
        onProfileChanged = { state.profile = it },
        enabled = !state.matching,
      )
      Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End),
        verticalAlignment = Alignment.CenterVertically,
      ) {
        if (state.matching) {
          CircularProgressIndicator(modifier = Modifier.size(24.dp))
        } else {
          TextButton(onClick = finish) { Text(appText(AppText.ABOUT_ME_SKIP)) }
          Button(
            onClick = {
              scope.launch {
                // Skip after the Needs were ticked still leaves the profile as it was.
                if (!state.matchNew(model)) {
                  viewModel.save(state.profile)
                  finish()
                }
              }
            }
          ) {
            Text(appText(AppText.ABOUT_ME_CONTINUE))
          }
        }
      }
    }
  }
}
