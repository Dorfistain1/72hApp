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

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import cz.app72h.asistent.core.languageChoices
import cz.app72h.asistent.core.shownLanguage
import cz.app72h.asistent.data.KnowledgeBaseRepository
import cz.app72h.asistent.ui.text.AppText
import cz.app72h.asistent.ui.text.LocalAppTexts
import cz.app72h.asistent.ui.text.appText

/** Lets the Citizen pick the app language among those of the Knowledge Base. Saves at once. */
@Composable
fun LanguagePickerDialog(repository: KnowledgeBaseRepository, onDismissed: () -> Unit) {
  val kb = repository.knowledgeBase
  // Read from the App Texts, so the mark moves as soon as a language is picked.
  val shown = shownLanguage(LocalAppTexts.current.citizenLanguage, kb)

  AlertDialog(
    onDismissRequest = onDismissed,
    title = { Text(appText(AppText.LANGUAGE_TITLE)) },
    text = {
      Column(modifier = Modifier.selectableGroup()) {
        for (choice in languageChoices(kb)) {
          Row(
            modifier =
              Modifier.fillMaxWidth()
                .selectable(
                  selected = choice.language == shown,
                  role = Role.RadioButton,
                  onClick = { repository.pickLanguage(choice.language) },
                )
                .padding(vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
          ) {
            // The whole row selects, so the button itself takes no clicks.
            RadioButton(selected = choice.language == shown, onClick = null)
            Text(
              choice.name,
              style = MaterialTheme.typography.bodyLarge,
              modifier = Modifier.padding(start = 16.dp),
            )
          }
        }
      }
    },
    confirmButton = {
      TextButton(onClick = onDismissed) { Text(appText(AppText.COMMON_CLOSE)) }
    },
  )
}
