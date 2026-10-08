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

package cz.app72h.asistent.ui.llmchat

import android.util.Log
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.hilt.navigation.compose.hiltViewModel
import cz.app72h.asistent.data.BuiltInTaskId
import cz.app72h.asistent.data.EMPTY_MODEL
import cz.app72h.asistent.data.Model
import cz.app72h.asistent.ui.common.chat.ChatMessageText
import cz.app72h.asistent.ui.common.chat.ChatView
import cz.app72h.asistent.ui.common.chat.SendMessageTrigger
import cz.app72h.asistent.ui.knowledgecard.LocalKnowledgeBaseRepository
import cz.app72h.asistent.ui.modelmanager.ModelManagerViewModel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

private const val TAG = "AGLlmChatScreen"

/** How long the model stays loaded without a question before it is unloaded. */
private const val MODEL_IDLE_UNLOAD_MS = 5 * 60 * 1000L

@Composable
fun LlmChatScreen(
  modelManagerViewModel: ModelManagerViewModel,
  navigateUp: () -> Unit,
  modifier: Modifier = Modifier,
  taskId: String = BuiltInTaskId.LLM_CHAT,
  onFirstToken: (Model) -> Unit = {},
  onGenerateResponseDone: (Model) -> Unit = {},
  composableBelowMessageList: @Composable (Model) -> Unit = {},
  viewModel: LlmChatViewModel = hiltViewModel(),
  allowEditingSystemPrompt: Boolean = false,
  curSystemPrompt: String = "",
  onSystemPromptChanged: (String) -> Unit = {},
  emptyStateComposable: @Composable (Model) -> Unit = {},
  sendMessageTrigger: SendMessageTrigger? = null,
) {
  ChatViewWrapper(
    viewModel = viewModel,
    modelManagerViewModel = modelManagerViewModel,
    taskId = taskId,
    navigateUp = navigateUp,
    modifier = modifier,
    onFirstToken = onFirstToken,
    onGenerateResponseDone = onGenerateResponseDone,
    composableBelowMessageList = composableBelowMessageList,
    allowEditingSystemPrompt = allowEditingSystemPrompt,
    curSystemPrompt = curSystemPrompt,
    onSystemPromptChanged = onSystemPromptChanged,
    emptyStateComposable = emptyStateComposable,
    sendMessageTrigger = sendMessageTrigger,
  )
}

@Composable
fun ChatViewWrapper(
  viewModel: LlmChatViewModelBase,
  modelManagerViewModel: ModelManagerViewModel,
  taskId: String,
  navigateUp: () -> Unit,
  modifier: Modifier = Modifier,
  onFirstToken: (Model) -> Unit = {},
  onGenerateResponseDone: (Model) -> Unit = {},
  composableBelowMessageList: @Composable (Model) -> Unit = {},
  emptyStateComposable: @Composable (Model) -> Unit = {},
  allowEditingSystemPrompt: Boolean = false,
  curSystemPrompt: String = "",
  onSystemPromptChanged: (String) -> Unit = {},
  sendMessageTrigger: SendMessageTrigger? = null,
) {
  val context = LocalContext.current
  val task = modelManagerViewModel.getTaskById(id = taskId)!!
  val uiState by viewModel.uiState.collectAsState()
  val selectedModel = modelManagerViewModel.uiState.collectAsState().value.selectedModel
  val initStatus by selectedModel.initStatusFlow.collectAsState()

  // The last conversation comes back when the chat opens, e.g. after Android killed the app: once
  // the start model is selected, so it lands in that model's chat.
  LaunchedEffect(selectedModel.name) {
    if (selectedModel.name != EMPTY_MODEL.name) {
      viewModel.restoreLastConversation(model = selectedModel, taskId = taskId)
    }
  }

  // An idle model is unloaded to save battery; the next question loads it again (onSendMessage).
  // The model counts as loaded until the unload finishes, so a question meanwhile waits for it.
  val scope = rememberCoroutineScope()
  var unloading by remember { mutableStateOf(false) }
  val loaded = initStatus is Model.InitializationStatus.Initialized
  LaunchedEffect(selectedModel.name, loaded, uiState.inProgress) {
    if (loaded && !uiState.inProgress) {
      delay(MODEL_IDLE_UNLOAD_MS)
      Log.d(TAG, "Unloading '${selectedModel.name}' after ${MODEL_IDLE_UNLOAD_MS / 1000} s idle")
      unloading = true
      modelManagerViewModel.cleanupModel(
        context = context,
        task = task,
        model = selectedModel,
        onDone = { unloading = false },
      )
    }
  }

  CompositionLocalProvider(
    LocalKnowledgeBaseRepository provides viewModel.knowledgeBaseRepository
  ) {
    ChatView(
      task = task,
      viewModel = viewModel,
      modelManagerViewModel = modelManagerViewModel,
      onSendMessage = { model, messages ->
        for (message in messages) {
          viewModel.addMessage(model = model, message = message)
        }

        var text = ""
        var chatMessageText: ChatMessageText? = null
        for (message in messages) {
          if (message is ChatMessageText) {
            chatMessageText = message
            text = message.content
          }
        }
        if (text.isNotEmpty() && chatMessageText != null) {
          scope.launch {
            // Loads the model again if it was unloaded while idle; does nothing when it is loaded.
            snapshotFlow { unloading }.first { !it }
            modelManagerViewModel.initializeModel(context = context, task = task, model = model)
            viewModel.generateResponse(
              model = model,
              input = text,
              onFirstToken = onFirstToken,
              onDone = { onGenerateResponseDone(model) },
              onError = { errorMessage ->
                viewModel.handleError(
                  context = context,
                  task = task,
                  model = model,
                  errorMessage = errorMessage,
                  modelManagerViewModel = modelManagerViewModel,
                )
              },
            )
          }
        }
      },
      onRunAgainClicked = { model, message ->
        if (message is ChatMessageText) {
          viewModel.runAgain(
            model = model,
            message = message,
            onError = { errorMessage ->
              viewModel.handleError(
                context = context,
                task = task,
                model = model,
                errorMessage = errorMessage,
                modelManagerViewModel = modelManagerViewModel,
              )
            },
          )
        }
      },
      onNewChatClicked = {
        viewModel.startNewConversation(model = modelManagerViewModel.uiState.value.selectedModel)
      },
      showStopButtonInInputWhenInProgress = true,
      onStopButtonClicked = { model -> viewModel.stopResponse(model = model) },
      navigateUp = navigateUp,
      modifier = modifier,
      composableBelowMessageList = composableBelowMessageList,
      emptyStateComposable = emptyStateComposable,
      allowEditingSystemPrompt = allowEditingSystemPrompt,
      curSystemPrompt = curSystemPrompt,
      onSystemPromptChanged = onSystemPromptChanged,
      sendMessageTrigger = sendMessageTrigger,
    )
  }
}
