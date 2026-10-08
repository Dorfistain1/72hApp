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

package cz.app72h.asistent.ui.developer

import androidx.annotation.StringRes
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import cz.app72h.asistent.BuildConfig
import cz.app72h.asistent.R
import cz.app72h.asistent.core.AnswerEngine
import cz.app72h.asistent.data.Model
import cz.app72h.asistent.data.ModelDownloadStatusType
import cz.app72h.asistent.data.Task
import cz.app72h.asistent.ui.modelmanager.ModelManagerViewModel
import cz.app72h.asistent.ui.text.AppText
import cz.app72h.asistent.ui.text.appText

/** The team's build has the developer screen. */
val developerScreen: DeveloperScreen? = DevDeveloperScreen

private object DevDeveloperScreen : DeveloperScreen {
  @Composable
  override fun Show(
    task: Task,
    currentModel: Model,
    modelManagerViewModel: ModelManagerViewModel,
    canChooseModel: Boolean,
    onModelChosen: (Model) -> Unit,
    onDismissed: () -> Unit,
  ) {
    DeveloperDialog(
      task,
      currentModel,
      modelManagerViewModel,
      canChooseModel,
      onModelChosen,
      onDismissed,
    )
  }
}

/**
 * Chooses the answer engine and the model independently, so engines can be compared on the same
 * model and models on the same engine. Each choice is saved at once and survives a restart. A new
 * engine applies from the next question; a new model loads like one picked in the model picker.
 */
@Composable
private fun DeveloperDialog(
  task: Task,
  currentModel: Model,
  modelManagerViewModel: ModelManagerViewModel,
  canChooseModel: Boolean,
  onModelChosen: (Model) -> Unit,
  onDismissed: () -> Unit,
) {
  val options = modelManagerViewModel.developerOptions
  val uiState by modelManagerViewModel.uiState.collectAsState()
  var engine by remember { mutableStateOf(options.engine()) }
  var modelName by remember { mutableStateOf(currentModel.name) }

  AlertDialog(
    onDismissRequest = onDismissed,
    title = { Text(stringResource(R.string.developer_screen_title)) },
    text = {
      Column(
        modifier = Modifier.verticalScroll(rememberScrollState()),
        verticalArrangement = Arrangement.spacedBy(8.dp),
      ) {
        Text(
          stringResource(
            R.string.developer_screen_build,
            "${BuildConfig.APPLICATION_ID} ${BuildConfig.VERSION_NAME}",
          ),
          style = MaterialTheme.typography.bodySmall,
          color = MaterialTheme.colorScheme.onSurfaceVariant,
        )

        SectionTitle(R.string.developer_screen_engine)
        for (offered in options.offeredEngines) {
          Choice(
            label = stringResource(offered.labelRes()),
            selected = offered == engine,
            onSelect = {
              engine = offered
              options.chooseEngine(offered)
            },
          )
        }

        SectionTitle(R.string.developer_screen_model)
        for (model in task.models) {
          val downloaded =
            uiState.modelDownloadStatus[model.name]?.status == ModelDownloadStatusType.SUCCEEDED
          Choice(
            label = model.name,
            detail =
              stringResource(
                if (downloaded) R.string.developer_screen_downloaded
                else R.string.developer_screen_not_downloaded
              ),
            selected = model.name == modelName,
            enabled = canChooseModel,
            onSelect = {
              modelName = model.name
              options.chooseModel(model.name)
              onModelChosen(model)
            },
          )
        }
      }
    },
    confirmButton = {
      TextButton(onClick = onDismissed) { Text(appText(AppText.COMMON_CLOSE)) }
    },
  )
}

@StringRes
private fun AnswerEngine.labelRes(): Int =
  when (this) {
    AnswerEngine.CARD_SEARCH -> R.string.developer_screen_engine_card_search
    AnswerEngine.SKILLS -> R.string.developer_screen_engine_skills
  }

@Composable
private fun SectionTitle(@StringRes labelRes: Int) {
  Text(
    stringResource(labelRes),
    style = MaterialTheme.typography.titleSmall,
    modifier = Modifier.padding(top = 8.dp),
  )
}

@Composable
private fun Choice(
  label: String,
  selected: Boolean,
  onSelect: () -> Unit,
  detail: String? = null,
  enabled: Boolean = true,
) {
  Row(
    modifier =
      Modifier.fillMaxWidth()
        .selectable(
          selected = selected,
          enabled = enabled,
          role = Role.RadioButton,
          onClick = onSelect,
        ),
    verticalAlignment = Alignment.CenterVertically,
  ) {
    // The whole row selects, so the radio button itself takes no clicks.
    RadioButton(selected = selected, onClick = null, enabled = enabled)
    Column(modifier = Modifier.padding(start = 12.dp)) {
      Text(label, style = MaterialTheme.typography.bodyMedium)
      if (detail != null) {
        Text(
          detail,
          style = MaterialTheme.typography.bodySmall,
          color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
      }
    }
  }
}
