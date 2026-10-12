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
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import cz.app72h.asistent.BuildConfig
import cz.app72h.asistent.R
import cz.app72h.asistent.core.AnswerEngine
import cz.app72h.asistent.data.Model
import cz.app72h.asistent.data.ModelDownloadStatusType
import cz.app72h.asistent.data.Task
import cz.app72h.asistent.ui.modelmanager.ModelManagerViewModel
import cz.app72h.asistent.ui.text.AppText
import cz.app72h.asistent.ui.text.appText
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/** The team's build has the developer screen. */
val developerScreen: DeveloperScreen? = DevDeveloperScreen

private object DevDeveloperScreen : DeveloperScreen {
  @Composable
  override fun label(page: DeveloperPage): String =
    stringResource(
      when (page) {
        DeveloperPage.OPTIONS -> R.string.developer_screen_title
        DeveloperPage.TESTS -> R.string.tests_title
      }
    )

  @Composable
  override fun Show(
    page: DeveloperPage,
    task: Task,
    currentModel: Model,
    modelManagerViewModel: ModelManagerViewModel,
    canChooseModel: Boolean,
    onModelChosen: (Model) -> Unit,
    onDismissed: () -> Unit,
  ) {
    val testsViewModel: TestsViewModel = hiltViewModel()
    val accountViewModel: StudioAccountViewModel = hiltViewModel()
    // A run keeps the Tests open until it ends. Not signed in, Tests opens on the sign-in.
    var showTests by remember {
      mutableStateOf(
        testsViewModel.isRunning ||
          (page == DeveloperPage.TESTS && accountViewModel.account.value != null)
      )
    }
    if (showTests) {
      TestsDialog(
        viewModel = testsViewModel,
        task = task,
        currentModel = currentModel,
        modelManagerViewModel = modelManagerViewModel,
        onDismissed = { showTests = false },
      )
    } else {
      DeveloperDialog(
        task,
        currentModel,
        modelManagerViewModel,
        canChooseModel,
        onModelChosen,
        onTests = { showTests = true },
        onDismissed,
      )
    }
  }

  @Composable
  override fun WeakPhoneBar(onSwitchOff: () -> Unit, modifier: Modifier) {
    Surface(
      modifier = modifier.fillMaxWidth().windowInsetsPadding(WindowInsets.navigationBars),
      color = MaterialTheme.colorScheme.tertiaryContainer,
    ) {
      Row(
        modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
      ) {
        Text(
          stringResource(R.string.weak_phone_bar),
          style = MaterialTheme.typography.bodySmall,
          color = MaterialTheme.colorScheme.onTertiaryContainer,
          modifier = Modifier.weight(1f),
        )
        TextButton(onClick = onSwitchOff) { Text(stringResource(R.string.weak_phone_switch_off)) }
      }
    }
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
  onTests: () -> Unit,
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

        SectionTitle(R.string.weak_phone)
        val weakPhone by modelManagerViewModel.simulatesWeakPhone.collectAsState()
        Row(
          modifier =
            Modifier.fillMaxWidth()
              .toggleable(
                value = weakPhone,
                enabled = canChooseModel,
                role = Role.Switch,
                onValueChange = { on ->
                  modelManagerViewModel.simulateWeakPhone(on)
                  // The app changes to Preparation and the Tips reader behind this screen.
                  if (on) onDismissed()
                },
              ),
          verticalAlignment = Alignment.CenterVertically,
        ) {
          Text(
            stringResource(R.string.weak_phone_switch),
            style = MaterialTheme.typography.bodyMedium,
            modifier = Modifier.weight(1f),
          )
          Switch(checked = weakPhone, onCheckedChange = null, enabled = canChooseModel)
        }

        SectionTitle(R.string.studio_account)
        StudioAccountSection(canRunTests = canChooseModel, onTests = onTests)
      }
    },
    confirmButton = {
      TextButton(onClick = onDismissed) { Text(appText(AppText.COMMON_CLOSE)) }
    },
  )
}

/**
 * Signs in to the Studio with an Author's account (ADR-0006), which only tests need; signed in, it
 * opens the Tests. While a model loads or an answer is generated, the Tests wait.
 */
@Composable
private fun StudioAccountSection(canRunTests: Boolean, onTests: () -> Unit) {
  val viewModel: StudioAccountViewModel = hiltViewModel()
  val account by viewModel.account.collectAsState()
  val scope = rememberCoroutineScope()
  var email by remember { mutableStateOf("") }
  var password by remember { mutableStateOf("") }
  var busy by remember { mutableStateOf(false) }
  var error by remember { mutableStateOf<String?>(null) }

  val signedIn = account
  when {
    !viewModel.canSignIn -> Hint(stringResource(R.string.studio_cannot_sign_in))
    signedIn != null -> {
      Hint(stringResource(R.string.studio_signed_in, signedIn.name, signedIn.email))
      Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Button(enabled = canRunTests, onClick = onTests) { Text(stringResource(R.string.tests_open)) }
        OutlinedButton(onClick = { scope.launch { viewModel.signOut() } }) {
          Text(stringResource(R.string.studio_sign_out))
        }
      }
    }
    else -> {
      Hint(stringResource(R.string.studio_sign_in_hint))
      OutlinedTextField(
        value = email,
        onValueChange = { email = it },
        label = { Text(stringResource(R.string.studio_email)) },
        singleLine = true,
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
        modifier = Modifier.fillMaxWidth(),
      )
      OutlinedTextField(
        value = password,
        onValueChange = { password = it },
        label = { Text(stringResource(R.string.studio_password)) },
        singleLine = true,
        visualTransformation = PasswordVisualTransformation(),
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
        modifier = Modifier.fillMaxWidth(),
      )
      error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
      Button(
        enabled = !busy && email.isNotBlank() && password.isNotEmpty(),
        onClick = {
          busy = true
          error = null
          scope.launch {
            try {
              viewModel.signIn(email, password)
              password = ""
            } catch (e: CancellationException) {
              throw e
            } catch (e: Exception) {
              error = e.message ?: e.javaClass.simpleName
            } finally {
              busy = false
            }
          }
        },
      ) {
        Text(stringResource(R.string.studio_sign_in))
      }
    }
  }
}

@Composable
private fun Hint(text: String) {
  Text(
    text,
    style = MaterialTheme.typography.bodySmall,
    color = MaterialTheme.colorScheme.onSurfaceVariant,
  )
}

@StringRes
internal fun AnswerEngine.labelRes(): Int =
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
