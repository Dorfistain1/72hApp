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

import android.content.Context
import android.util.Log
import androidx.lifecycle.viewModelScope
import cz.app72h.asistent.agent.AgentRuntimeConfig
import cz.app72h.asistent.agent.AgentRuntimeExecutor
import cz.app72h.asistent.agent.AiChatExecutor
import cz.app72h.asistent.agent.sessions.LlmSessionManager
import cz.app72h.asistent.agent.sessions.generateSessionId
import cz.app72h.asistent.common.SystemPromptHelper
import cz.app72h.asistent.common.processLlmResponse
import cz.app72h.asistent.core.AnswerEngine
import cz.app72h.asistent.core.AnswerSettings
import cz.app72h.asistent.core.Assistant
import cz.app72h.asistent.core.CardSearchAssistant
import cz.app72h.asistent.core.DeveloperOptions
import cz.app72h.asistent.core.SkillAssistant
import cz.app72h.asistent.core.Speaker
import cz.app72h.asistent.core.Turn
import cz.app72h.asistent.data.CardSearchRepository
import cz.app72h.asistent.data.DataStoreRepository
import cz.app72h.asistent.data.KnowledgeBaseRepository
import cz.app72h.asistent.data.Model
import cz.app72h.asistent.data.SystemPromptRepository
import cz.app72h.asistent.data.Task
import cz.app72h.asistent.data.awaitInitialization
import cz.app72h.asistent.proto.ChatSessionProto
import cz.app72h.asistent.runtime.AgentExecutorLlmRuntime
import cz.app72h.asistent.tools.ToolAction
import cz.app72h.asistent.ui.common.chat.ChatMessageAnswer
import cz.app72h.asistent.ui.common.chat.ChatMessageError
import cz.app72h.asistent.ui.common.chat.ChatMessageInfo
import cz.app72h.asistent.ui.common.chat.ChatMessageLoading
import cz.app72h.asistent.ui.common.chat.ChatMessageMapper
import cz.app72h.asistent.ui.common.chat.ChatMessageText
import cz.app72h.asistent.ui.common.chat.ChatMessageType
import cz.app72h.asistent.ui.common.chat.ChatMessageWarning
import cz.app72h.asistent.ui.common.chat.ChatSide
import cz.app72h.asistent.ui.common.chat.ChatViewModel
import cz.app72h.asistent.ui.common.chat.ContextCompactionStatus
import cz.app72h.asistent.ui.common.chat.convertToLitertMessage
import cz.app72h.asistent.ui.modelmanager.ModelManagerViewModel
import com.google.ai.edge.litertlm.ExperimentalApi
import com.google.ai.edge.litertlm.Message
import dagger.hilt.android.lifecycle.HiltViewModel
import javax.inject.Inject
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.channels.SendChannel
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

private const val TAG = "AGLlmChatViewModel"

@OptIn(ExperimentalApi::class)
open class LlmChatViewModelBase(
  private val systemPromptRepository: SystemPromptRepository? = null,
  private val modelFeedbackRepository: Any? = null,
  override val runtimeExecutor: AgentRuntimeExecutor,
  llmSessionManager: LlmSessionManager,
  val knowledgeBaseRepository: KnowledgeBaseRepository,
  /** Holds the Citizen's answer settings. */
  private val dataStoreRepository: DataStoreRepository,
  private val cardSearchRepository: CardSearchRepository,
  /** Which answer engine answers; chosen on the developer screen in the dev build. */
  private val developerOptions: DeveloperOptions,
) : ChatViewModel(runtimeExecutor, llmSessionManager) {
  private val _uiSystemPrompt = MutableStateFlow("")
  val uiSystemPrompt = _uiSystemPrompt.asStateFlow()
  // The current task ID for the session.
  private var currentTaskId: String = ""
  // Active session transition job to ensure transitions (restore, new session, reset) do not race.
  private var sessionTransitionJob: Job? = null

  /**
   * Sets the system prompt in the UI.
   *
   * This method updates the UI system prompt without saving it to the repository or resetting the
   * session. It is primarily used for initializing the UI system prompt.
   *
   * @param systemPrompt The new system prompt to set in the UI.
   */
  fun setUISystemPrompt(systemPrompt: String) {
    _uiSystemPrompt.value = systemPrompt
  }

  /**
   * Loads the system prompt for the given [task] from the repository.
   *
   * @param task The task to load the system prompt for.
   */
  fun loadSystemPrompt(task: Task) {
    currentTaskId = task.id
    viewModelScope.launch {
      val effectivePrompt =
        SystemPromptHelper.getEffectiveSystemPrompt(systemPromptRepository, task)
      _uiSystemPrompt.value = effectivePrompt
    }
  }

  /**
   * Applies a system prompt change to the given [task] and [model].
   *
   * This method updates the UI system prompt, saves the new prompt to the repository, and resets
   * the session with the new prompt.
   *
   * @param task The task to apply the system prompt change to.
   * @param model The model to apply the system prompt change to.
   * @param newPrompt The new system prompt to apply.
   * @param systemPromptUpdatedMessage The message to add to the chat after the system prompt is
   *   updated.
   */
  fun applySystemPromptChange(
    task: Task,
    model: Model,
    newPrompt: String,
    systemPromptUpdatedMessage: String,
  ) {
    _uiSystemPrompt.value = newPrompt
    viewModelScope.launch {
      systemPromptRepository?.updateSystemPrompt(task.id, newPrompt)
      resetSession(
        task = task,
        model = model,
        systemInstruction = newPrompt,
        onDone = { addMessage(model, ChatMessageInfo(content = systemPromptUpdatedMessage)) },
      )
    }
  }

  /**
   * Answers the Citizen's question [input] through the card-search [Assistant], streaming the text
   * into the chat and finishing with a [ChatMessageAnswer] that carries the source cards.
   */
  open fun generateResponse(
    model: Model,
    input: String,
    onFirstToken: (Model) -> Unit = {},
    onDone: () -> Unit = {},
    onError: (String) -> Unit,
  ) {
    val accelerator = model.currentAccelerator?.name ?: ""
    viewModelScope.launch(Dispatchers.Default) {
      setInProgress(true)
      setPreparing(true)

      // The question itself was already added to the chat; it is not part of the history.
      val conversation =
        (uiState.value.messagesByModel[model.name] ?: emptyList())
          .filterIsInstance<ChatMessageText>()
          .mapNotNull { it.toTurn() }
          .dropLast(1)
      addMessage(model = model, message = ChatMessageLoading(accelerator = accelerator))

      val knowledgeBase = knowledgeBaseRepository.knowledgeBase
      val llm =
        AgentExecutorLlmRuntime(
          executor = runtimeExecutor,
          model = model,
          taskId = currentTaskId,
          sessionId = currentSessionId,
        )
      val assistant: Assistant =
        when (developerOptions.engine(default = model.tier?.engine ?: AnswerEngine.DEFAULT)) {
          AnswerEngine.CARD_SEARCH -> {
            // Starts preparing the card search if it is not ready, e.g. after the embedding
            // model finished downloading.
            cardSearchRepository.prepare(model)
            CardSearchAssistant(
              knowledgeBase = knowledgeBase,
              search = cardSearchRepository.cardSearch(knowledgeBase),
              llm = llm,
            )
          }
          AnswerEngine.SKILLS -> SkillAssistant(knowledgeBase = knowledgeBase, llm = llm)
        }
      val settings =
        AnswerSettings(
          citizenLanguage = knowledgeBaseRepository.citizenLanguage(),
          allowGuesses = dataStoreRepository.readAllowGuesses(),
          shortenAnswers = dataStoreRepository.readShortenAnswers(),
        )
      val start = System.currentTimeMillis()
      var streaming = false

      try {
        val answer =
          assistant.answer(question = input, conversation = conversation, settings = settings) {
            piece ->
            if (!streaming) {
              streaming = true
              if (getLastMessage(model = model) is ChatMessageLoading) {
                removeLastMessage(model = model)
              }
              addMessage(
                model = model,
                message =
                  ChatMessageText(content = "", side = ChatSide.AGENT, accelerator = accelerator),
              )
              setPreparing(false)
              onFirstToken(model)
            }
            updateLastTextMessageContentIncrementally(
              model = model,
              partialContent = piece,
              latencyMs = -1f,
            )
          }
        if (streaming) {
          replaceLastMessage(
            model = model,
            message =
              ChatMessageAnswer(
                content = processLlmResponse(answer.text),
                sourceCardIds = answer.sourceCards.map { it.id },
                isGuess = answer.isGuess,
                latencyMs = (System.currentTimeMillis() - start).toFloat(),
                accelerator = accelerator,
              ),
            type = ChatMessageType.TEXT,
          )
        } else if (getLastMessage(model = model) is ChatMessageLoading) {
          // Stopped, or the model said nothing.
          removeLastMessage(model = model)
        }
        setInProgress(false)
        setPreparing(false)
        onDone()
      } catch (e: CancellationException) {
        throw e
      } catch (e: Exception) {
        Log.e(TAG, "Error occurred while answering: ${e.message}", e)
        setInProgress(false)
        setPreparing(false)
        onError(e.message ?: e.toString())
      }
    }
  }

  fun stopResponse(model: Model) {
    Log.d(TAG, "Stopping response for model ${model.name}...")
    cancelCompaction()
    if (getContextCompactionStatus(model) == ContextCompactionStatus.COMPACTING) {
      setContextCompactionStatus(model, ContextCompactionStatus.IDLE)
    }
    if (getLastMessage(model = model) is ChatMessageLoading) {
      removeLastMessage(model = model)
    }
    setInProgress(false)
    runtimeExecutor.interrupt()
    Log.d(TAG, "Done stopping response")
  }

  fun resetSession(
    task: Task,
    model: Model,
    systemInstruction: String? = null,
    actionChannel: SendChannel<ToolAction>? = null,
    onDone: () -> Unit = {},
    enableConversationConstrainedDecoding: Boolean = false,
    initialMessages: List<Message> = listOf(),
    clearHistory: Boolean = true,
  ) {
    currentTaskId = task.id
    sessionTransitionJob?.cancel()
    sessionTransitionJob =
      viewModelScope.launch(Dispatchers.Default) {
        executeResetSession(
          task = task,
          model = model,
          systemInstruction = systemInstruction,
          actionChannel = actionChannel,
          onDone = onDone,
          enableConversationConstrainedDecoding = enableConversationConstrainedDecoding,
          initialMessages = initialMessages,
          clearHistory = clearHistory,
        )
      }
  }

  private suspend fun executeResetSession(
    task: Task,
    model: Model,
    systemInstruction: String? = null,
    actionChannel: SendChannel<ToolAction>? = null,
    onDone: () -> Unit = {},
    enableConversationConstrainedDecoding: Boolean = false,
    initialMessages: List<Message> = listOf(),
    clearHistory: Boolean = true,
  ) {
    setIsResettingSession(true)
    try {
      if (clearHistory) {
        currentSessionId = generateSessionId()
        clearAllMessages(model = model)
      }
      stopResponse(model = model)

      val config =
        AgentRuntimeConfig(
          sessionId = currentSessionId,
          model = model,
          taskId = task.id,
          actionChannel = actionChannel,
          enableConversationConstrainedDecoding = enableConversationConstrainedDecoding,
          systemInstruction = systemInstruction,
          initialMessages = initialMessages,
        )
      runtimeExecutor.resetSession(config = config)

      setIsResettingSession(false)
      onDone()
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      Log.e(TAG, "Failed to reset session: ${e.message}", e)
      setIsResettingSession(false)
    }
  }

  /**
   * Restores a saved chat session from persistent storage into the UI state and model runtime.
   *
   * @param session The protobuf representation of the session to restore.
   * @param task The task associated with this session.
   * @param model The active model to restore into.
   * @param systemInstruction Optional system instruction prompt to apply.
   * @param onDone Callback invoked when restoration is complete.
   */
  open fun restoreSession(
    session: ChatSessionProto,
    task: Task,
    model: Model,
    systemInstruction: String? = null,
    onDone: () -> Unit = {},
  ) {
    currentTaskId = task.id
    sessionTransitionJob?.cancel()
    sessionTransitionJob =
      viewModelScope.launch(Dispatchers.Default) {
        setIsResettingSession(true)
        stopResponse(model = model)

        try {
          val messages = ChatMessageMapper.deserializeProtoMessages(session.messagesList)
          ensureActive()

          currentSessionId = session.sessionId
          setRestoredMessages(model = model, messages = messages)

          val litertMessages = messages.mapNotNull { convertToLitertMessage(it) }
          executeResetSession(
            task = task,
            model = model,
            systemInstruction = systemInstruction ?: _uiSystemPrompt.value.ifEmpty { null },
            initialMessages = litertMessages,
            clearHistory = false,
            onDone = onDone,
          )
        } catch (e: CancellationException) {
          throw e
        } catch (e: Exception) {
          Log.e(TAG, "Failed to restore session: ${e.message}", e)
          setIsResettingSession(false)
        }
      }
  }

  /**
   * Starts a new empty chat session, resetting both UI state and model runtime.
   *
   * @param task The task associated with the new session.
   * @param model The active model for the new session.
   * @param systemInstruction Optional system instruction prompt to apply.
   * @param onDone Callback invoked when creation is complete.
   */
  open fun startNewSession(
    task: Task,
    model: Model,
    systemInstruction: String? = null,
    onDone: () -> Unit = {},
  ) {
    currentTaskId = task.id
    resetSession(
      task = task,
      model = model,
      systemInstruction = systemInstruction ?: _uiSystemPrompt.value.ifEmpty { null },
      initialMessages = emptyList(),
      clearHistory = true,
      onDone = onDone,
    )
  }

  fun runAgain(
    model: Model,
    message: ChatMessageText,
    onError: (String) -> Unit,
  ) {
    viewModelScope.launch(Dispatchers.Default) {
      // Wait for model to be initialized.
      if (model.instance == null) {
        try {
          model.awaitInitialization()
        } catch (e: Exception) {
          onError("Model initialization failed: ${e.message}")
          return@launch
        }
      }
      if (model.instance == null) {
        onError("Model not initialized.")
        return@launch
      }

      // Clone the clicked message and add it.
      addMessage(model = model, message = message.clone())

      // Run inference.
      generateResponse(model = model, input = message.content, onError = onError)
    }
  }

  fun handleError(
    context: Context,
    task: Task,
    model: Model,
    modelManagerViewModel: ModelManagerViewModel,
    errorMessage: String,
  ) {
    // Remove the "loading" message.
    if (getLastMessage(model = model) is ChatMessageLoading) {
      removeLastMessage(model = model)
    }

    // Show error message.
    addMessage(model = model, message = ChatMessageError(content = errorMessage))

    // Clean up and re-initialize.
    viewModelScope.launch(Dispatchers.Default) {
      modelManagerViewModel.cleanupModel(
        context = context,
        task = task,
        model = model,
        onDone = {
          modelManagerViewModel.initializeModel(
            context = context,
            task = task,
            model = model,
            onDone = {
              // Add a warning message for re-initializing the session.
              addMessage(
                model = model,
                message = ChatMessageWarning(content = "Session re-initialized"),
              )
            },
            onError = {
              addMessage(
                model = model,
                message =
                  ChatMessageError(
                    content = "Failed to re-initialize session, please restart the app"
                  ),
              )
            },
          )
        },
      )
    }
  }
}

@HiltViewModel
open class LlmChatViewModel
@Inject
constructor(
  systemPromptRepository: SystemPromptRepository,
  @AiChatExecutor runtimeExecutor: AgentRuntimeExecutor,
  llmSessionManager: LlmSessionManager,
  knowledgeBaseRepository: KnowledgeBaseRepository,
  dataStoreRepository: DataStoreRepository,
  cardSearchRepository: CardSearchRepository,
  developerOptions: DeveloperOptions,
) :
  LlmChatViewModelBase(
    systemPromptRepository,
    null,
    runtimeExecutor,
    llmSessionManager,
    knowledgeBaseRepository,
    dataStoreRepository,
    cardSearchRepository,
    developerOptions,
  )

/** The message as a conversation turn for the Assistant; null for system messages. */
private fun ChatMessageText.toTurn(): Turn? =
  when (side) {
    ChatSide.USER -> Turn(Speaker.CITIZEN, content)
    // An answer keeps its cards, so a follow-up question can continue from them.
    ChatSide.AGENT ->
      Turn(Speaker.ASSISTANT, content, (this as? ChatMessageAnswer)?.sourceCardIds.orEmpty())
    ChatSide.SYSTEM -> null
  }
