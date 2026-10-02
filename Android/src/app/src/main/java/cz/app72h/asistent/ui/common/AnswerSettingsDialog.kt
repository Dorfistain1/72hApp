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

import androidx.annotation.StringRes
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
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
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import cz.app72h.asistent.R
import cz.app72h.asistent.data.DataStoreRepository

/** Lets the Citizen switch Guesses on and answer shortening off. Each switch saves at once. */
@Composable
fun AnswerSettingsDialog(dataStoreRepository: DataStoreRepository, onDismissed: () -> Unit) {
  var allowGuesses by remember { mutableStateOf(dataStoreRepository.readAllowGuesses()) }
  var shortenAnswers by remember { mutableStateOf(dataStoreRepository.readShortenAnswers()) }

  AlertDialog(
    onDismissRequest = onDismissed,
    title = { Text(stringResource(R.string.answer_settings_title)) },
    text = {
      Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
        SettingSwitch(
          labelRes = R.string.answer_settings_allow_guesses,
          descriptionRes = R.string.answer_settings_allow_guesses_description,
          checked = allowGuesses,
          onCheckedChange = {
            allowGuesses = it
            dataStoreRepository.saveAllowGuesses(it)
          },
        )
        SettingSwitch(
          labelRes = R.string.answer_settings_shorten_answers,
          descriptionRes = R.string.answer_settings_shorten_answers_description,
          checked = shortenAnswers,
          onCheckedChange = {
            shortenAnswers = it
            dataStoreRepository.saveShortenAnswers(it)
          },
        )
      }
    },
    confirmButton = {
      TextButton(onClick = onDismissed) { Text(stringResource(R.string.close)) }
    },
  )
}

@Composable
private fun SettingSwitch(
  @StringRes labelRes: Int,
  @StringRes descriptionRes: Int,
  checked: Boolean,
  onCheckedChange: (Boolean) -> Unit,
) {
  Row(
    modifier =
      Modifier.fillMaxWidth()
        .toggleable(value = checked, role = Role.Switch, onValueChange = onCheckedChange),
    verticalAlignment = Alignment.CenterVertically,
  ) {
    Column(modifier = Modifier.weight(1f).padding(end = 16.dp)) {
      Text(stringResource(labelRes), style = MaterialTheme.typography.titleSmall)
      Text(
        stringResource(descriptionRes),
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
      )
    }
    // The whole row toggles, so the switch itself takes no clicks.
    Switch(checked = checked, onCheckedChange = null)
  }
}
