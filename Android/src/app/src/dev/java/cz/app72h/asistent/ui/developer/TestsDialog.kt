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
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.systemBars
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import cz.app72h.asistent.R
import cz.app72h.asistent.core.AnswerEngine
import cz.app72h.asistent.core.TestConfiguration
import cz.app72h.asistent.core.TestRunProgress
import cz.app72h.asistent.data.Accelerator
import cz.app72h.asistent.data.Model
import cz.app72h.asistent.data.ModelDownloadStatusType
import cz.app72h.asistent.data.Task
import cz.app72h.asistent.ui.modelmanager.ModelManagerViewModel

/**
 * Runs a Test Set of the Studio (ADR-0006): the Author picks one and the configurations, and
 * watches the answers being uploaded. While it runs the screen stays on and the dialog closes only
 * by cancelling. Team-facing, so its wording is English string resources, not App Texts.
 */
@Composable
fun TestsDialog(
  viewModel: TestsViewModel,
  task: Task,
  currentModel: Model,
  modelManagerViewModel: ModelManagerViewModel,
  onDismissed: () -> Unit,
) {
  val context = LocalContext.current
  val uiState by viewModel.uiState.collectAsState()
  val modelManagerUiState by modelManagerViewModel.uiState.collectAsState()
  val running = uiState.run is TestRunState.Running
  val downloaded =
    task.models.filter {
      modelManagerUiState.modelDownloadStatus[it.name]?.status == ModelDownloadStatusType.SUCCEEDED
    }

  LaunchedEffect(Unit) {
    if (uiState.testSets == null) viewModel.loadTestSets()
    viewModel.chooseModelIfNone(currentModel)
  }

  // A run takes long; the phone must not lock meanwhile.
  val view = LocalView.current
  DisposableEffect(running) {
    view.keepScreenOn = running
    onDispose { view.keepScreenOn = false }
  }

  Dialog(
    onDismissRequest = { if (!running) onDismissed() },
    properties =
      DialogProperties(
        usePlatformDefaultWidth = false,
        dismissOnBackPress = !running,
        dismissOnClickOutside = false,
      ),
  ) {
    Surface(modifier = Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.surface) {
      Column(
        modifier =
          Modifier.fillMaxSize()
            .windowInsetsPadding(WindowInsets.systemBars)
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
      ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
          Text(
            stringResource(R.string.tests_title),
            style = MaterialTheme.typography.titleLarge,
            modifier = Modifier.weight(1f),
          )
          TextButton(enabled = !running, onClick = onDismissed) {
            Text(stringResource(R.string.tests_close))
          }
        }
        when (val run = uiState.run) {
          TestRunState.Idle ->
            Choosing(viewModel, uiState, downloaded) { configurations ->
              viewModel.start(context, task, modelManagerViewModel, configurations)
            }
          is TestRunState.Running -> Running(run, onCancel = viewModel::cancel)
          is TestRunState.Finished ->
            Ended(stringResource(R.string.tests_finished, run.answers), viewModel::dismissResult)
          is TestRunState.Cancelled ->
            Ended(stringResource(R.string.tests_cancelled, run.answers), viewModel::dismissResult)
          is TestRunState.Failed ->
            Ended(
              stringResource(R.string.tests_failed, run.message, run.answers),
              viewModel::dismissResult,
              isError = true,
            )
        }
      }
    }
  }
}

@Composable
private fun Choosing(
  viewModel: TestsViewModel,
  uiState: TestsUiState,
  downloaded: List<Model>,
  onRun: (List<TestConfiguration>) -> Unit,
) {
  val choices = uiState.choices

  SectionTitle(R.string.tests_set)
  when {
    uiState.loading -> LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
    uiState.loadError != null ->
      Text(
        stringResource(R.string.tests_load_failed, uiState.loadError),
        color = MaterialTheme.colorScheme.error,
      )
    uiState.testSets?.isEmpty() == true -> Text(stringResource(R.string.tests_none))
  }
  for (set in uiState.testSets.orEmpty()) {
    Choice(
      label = set.name,
      selected = set.id == uiState.chosenSet?.id,
      onSelect = { viewModel.chooseSet(set) },
    )
  }
  OutlinedButton(enabled = !uiState.loading, onClick = viewModel::loadTestSets) {
    Text(stringResource(R.string.tests_reload))
  }

  SectionTitle(R.string.tests_models)
  if (downloaded.isEmpty()) Text(stringResource(R.string.tests_no_models))
  for (model in downloaded) {
    Tick(model.name, model.name in choices.models) { ticked ->
      viewModel.updateChoices { it.copy(models = it.models.toggled(model.name, ticked)) }
    }
  }

  SectionTitle(R.string.tests_engines)
  for (engine in AnswerEngine.entries) {
    Tick(stringResource(engine.labelRes()), engine in choices.engines) { ticked ->
      viewModel.updateChoices { it.copy(engines = it.engines.toggled(engine, ticked)) }
    }
  }
  Text(
    stringResource(R.string.tests_engine_skills_note),
    style = MaterialTheme.typography.bodySmall,
    color = MaterialTheme.colorScheme.onSurfaceVariant,
  )

  SectionTitle(R.string.tests_accelerators)
  for (accelerator in listOf(Accelerator.CPU, Accelerator.GPU)) {
    Tick(accelerator.label, accelerator.label in choices.accelerators) { ticked ->
      viewModel.updateChoices {
        it.copy(accelerators = it.accelerators.toggled(accelerator.label, ticked))
      }
    }
  }

  SectionTitle(R.string.tests_guesses)
  for (guesses in listOf(false, true)) {
    Tick(
      stringResource(if (guesses) R.string.tests_guesses_on else R.string.tests_guesses_off),
      guesses in choices.guesses,
    ) { ticked ->
      viewModel.updateChoices { it.copy(guesses = it.guesses.toggled(guesses, ticked)) }
    }
  }

  val configurations = viewModel.configurations(downloaded, choices)
  SectionTitle(R.string.tests_run)
  Text(stringResource(R.string.tests_configurations, configurations.size))
  for (configuration in configurations) {
    Text(
      configuration.label(),
      style = MaterialTheme.typography.bodySmall,
      color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
  }
  Button(
    enabled = uiState.chosenSet != null && configurations.isNotEmpty(),
    onClick = { onRun(configurations) },
  ) {
    Text(stringResource(R.string.tests_run))
  }
}

@Composable
private fun Running(run: TestRunState.Running, onCancel: () -> Unit) {
  Text(stringResource(R.string.tests_screen_on))
  when (val progress = run.progress) {
    null,
    is TestRunProgress.Finished,
    is TestRunProgress.UploadFailed -> LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
    is TestRunProgress.Preparing -> {
      LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
      Text(stringResource(R.string.tests_preparing, progress.configuration.label()))
    }
    is TestRunProgress.Answering -> {
      LinearProgressIndicator(
        progress = { progress.done.toFloat() / progress.total.coerceAtLeast(1) },
        modifier = Modifier.fillMaxWidth(),
      )
      Text(stringResource(R.string.tests_answering, progress.done + 1, progress.total))
      Text(progress.configuration.label(), style = MaterialTheme.typography.bodySmall)
      Text(progress.testCase.question, style = MaterialTheme.typography.bodyMedium)
    }
  }
  run.uploadFailed?.let {
    Text(
      stringResource(R.string.tests_upload_failed, it.message, it.attempt),
      color = MaterialTheme.colorScheme.error,
    )
  }
  OutlinedButton(onClick = onCancel) { Text(stringResource(R.string.tests_cancel)) }
}

@Composable
private fun Ended(message: String, onBack: () -> Unit, isError: Boolean = false) {
  Text(message, color = if (isError) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface)
  Button(onClick = onBack) { Text(stringResource(R.string.tests_close)) }
}

@Composable
private fun TestConfiguration.label(): String =
  stringResource(
    R.string.tests_configuration,
    model,
    stringResource(engine.labelRes()),
    accelerator,
    stringResource(if (allowGuesses) R.string.tests_guesses_on else R.string.tests_guesses_off),
  )

private fun <T> Set<T>.toggled(item: T, ticked: Boolean): Set<T> = if (ticked) this + item else this - item

@Composable
private fun Tick(label: String, checked: Boolean, onChange: (Boolean) -> Unit) {
  Row(
    modifier =
      Modifier.fillMaxWidth().toggleable(value = checked, role = Role.Checkbox, onValueChange = onChange),
    verticalAlignment = Alignment.CenterVertically,
  ) {
    // The whole row ticks, so the box itself takes no clicks.
    Checkbox(checked = checked, onCheckedChange = null)
    Text(label, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(start = 12.dp))
  }
}

@Composable
private fun Choice(label: String, selected: Boolean, onSelect: () -> Unit) {
  Row(
    modifier =
      Modifier.fillMaxWidth().selectable(selected = selected, role = Role.RadioButton, onClick = onSelect),
    verticalAlignment = Alignment.CenterVertically,
  ) {
    RadioButton(selected = selected, onClick = null)
    Text(label, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(start = 12.dp))
  }
}

@Composable
private fun SectionTitle(@StringRes labelRes: Int) {
  Text(
    stringResource(labelRes),
    style = MaterialTheme.typography.titleSmall,
    modifier = Modifier.padding(top = 8.dp),
  )
}
