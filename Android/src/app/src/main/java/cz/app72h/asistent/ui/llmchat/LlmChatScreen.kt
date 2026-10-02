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

import androidx.hilt.navigation.compose.hiltViewModel
import android.util.Log
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import cz.app72h.asistent.agent.sessions.generateSessionId
import cz.app72h.asistent.data.BuiltInTaskId
import cz.app72h.asistent.data.Model
import cz.app72h.asistent.data.Task
import cz.app72h.asistent.ui.common.chat.ChatMessage
import cz.app72h.asistent.ui.common.chat.ChatMessageMapper
import cz.app72h.asistent.ui.common.chat.ChatMessageText
import cz.app72h.asistent.ui.common.chat.ChatView
import cz.app72h.asistent.ui.common.chat.SendMessageTrigger
import cz.app72h.asistent.ui.knowledgecard.LocalKnowledgeBaseRepository
import cz.app72h.asistent.ui.modelmanager.ModelManagerViewModel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

private const val TAG = "AGLlmChatScreen"

@Composable
fun LlmChatScreen(
  modelManagerViewModel: ModelManagerViewModel,
  navigateUp: () -> Unit,
  modifier: Modifier = Modifier,
  taskId: String = BuiltInTaskId.LLM_CHAT,
  onFirstToken: (Model) -> Unit = {},
  onGenerateResponseDone: (Model) -> Unit = {},
  onResetSessionClickedOverride: ((Task, Model, List<ChatMessage>, Boolean) -> Unit)? = null,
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
    onResetSessionClickedOverride = onResetSessionClickedOverride,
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
  onResetSessionClickedOverride: ((Task, Model, List<ChatMessage>, Boolean) -> Unit)? = null,
  composableBelowMessageList: @Composable (Model) -> Unit = {},
  emptyStateComposable: @Composable (Model) -> Unit = {},
  allowEditingSystemPrompt: Boolean = false,
  curSystemPrompt: String = "",
  onSystemPromptChanged: (String) -> Unit = {},
  sendMessageTrigger: SendMessageTrigger? = null,
) {
  val context = LocalContext.current
  val task = modelManagerViewModel.getTaskById(id = taskId)!!
  val scope = rememberCoroutineScope()
  var sessionRestoreJob by remember { mutableStateOf<Job?>(null) }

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
      onRestoreSessionClicked = { session ->
        sessionRestoreJob?.cancel()
        val selectedModel = modelManagerViewModel.uiState.value.selectedModel
        if (onResetSessionClickedOverride != null) {
          viewModel.stopResponse(model = selectedModel)
          viewModel.setIsResettingSession(true)
          sessionRestoreJob = scope.launch {
            try {
              val messages = ChatMessageMapper.deserializeProtoMessages(session.messagesList)
              ensureActive()
              viewModel.currentSessionId = session.sessionId
              viewModel.setRestoredMessages(model = selectedModel, messages = messages)
              onResetSessionClickedOverride(
                task,
                selectedModel,
                messages,
                /* clearHistory= */ false,
              )
            } catch (e: CancellationException) {
              throw e
            } catch (e: Exception) {
              Log.e(TAG, "Failed to restore session: ${e.message}", e)
            } finally {
              if (coroutineContext.isActive) {
                viewModel.setIsResettingSession(false)
              }
            }
          }
        } else {
          viewModel.restoreSession(
            session = session,
            task = task,
            model = selectedModel,
            systemInstruction = curSystemPrompt,
          )
        }
      },
      onNewChatClicked = {
        sessionRestoreJob?.cancel()
        val selectedModel = modelManagerViewModel.uiState.value.selectedModel
        if (onResetSessionClickedOverride != null) {
          viewModel.stopResponse(model = selectedModel)
          viewModel.setIsResettingSession(false)
          viewModel.currentSessionId = generateSessionId()
          viewModel.clearAllMessages(model = selectedModel)
          onResetSessionClickedOverride(task, selectedModel, emptyList(), /* clearHistory= */ true)
        } else {
          viewModel.startNewSession(
            task = task,
            model = selectedModel,
            systemInstruction = curSystemPrompt,
          )
        }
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
