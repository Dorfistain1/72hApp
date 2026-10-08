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

package cz.app72h.asistent.ui.common.chat

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.graphics.Bitmap
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.dimensionResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import cz.app72h.asistent.R
import cz.app72h.asistent.data.Config
import cz.app72h.asistent.data.Model
import cz.app72h.asistent.data.Task
import cz.app72h.asistent.ui.common.ErrorDialog
import cz.app72h.asistent.ui.common.LowBatteryWarning
import cz.app72h.asistent.ui.common.RotationalLoader
import cz.app72h.asistent.ui.common.ScrollToBottomButton
import cz.app72h.asistent.ui.modelmanager.ModelManagerViewModel
import cz.app72h.asistent.ui.text.AppText
import cz.app72h.asistent.ui.tips.LoadingTips
import cz.app72h.asistent.ui.text.appText
import cz.app72h.asistent.ui.theme.customColors
import kotlinx.coroutines.android.awaitFrame
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch

private const val TAG = "AGChatPanel"
private const val SCROLL_ANIMATION_DURATION_MS = 300

/** Composable function for the main chat panel, displaying messages and handling user input. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ChatPanel(
  modelManagerViewModel: ModelManagerViewModel,
  task: Task,
  selectedModel: Model,
  viewModel: ChatViewModel,
  innerPadding: PaddingValues,
  modifier: Modifier = Modifier,
  onSendMessage: (Model, List<ChatMessage>) -> Unit,
  onRunAgainClicked: (Model, ChatMessage) -> Unit,
  navigateUp: () -> Unit,
  onStopButtonClicked: () -> Unit = {},
  onImageSelected: (bitmaps: List<Bitmap>, selectedBitmapIndex: Int) -> Unit = { _, _ -> },
  showStopButtonInInputWhenInProgress: Boolean = false,
  emptyStateComposable: @Composable (Model) -> Unit = {},
  onNewChatClicked: () -> Unit = {},
) {
  val uiState by viewModel.uiState.collectAsState()
  val modelManagerUiState by modelManagerViewModel.uiState.collectAsState()
  val messages = uiState.messagesByModel[selectedModel.name] ?: listOf()
  val modelInitStatus by selectedModel.initStatusFlow.collectAsState()
  val scope = rememberCoroutineScope()
  val snackbarHostState = remember { SnackbarHostState() }
  val context = LocalContext.current
  val clipboard =
    remember(context) { context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager }
  val copyToClipboard: (String) -> Unit =
    remember(clipboard) {
      { text -> clipboard.setPrimaryClip(ClipData.newPlainText("message", text)) }
    }
  var curMessage by remember { mutableStateOf("") } // Correct state
  val focusManager = LocalFocusManager.current

  // List state to control scrolling.
  val listState = rememberScrollState()
  val density = LocalDensity.current

  var showErrorDialog by remember { mutableStateOf(false) }
  var customErrorMessage by remember { mutableStateOf<String?>(null) }
  var showFeedbackDialog by remember { mutableStateOf(false) }
  var isPositiveFeedback by remember { mutableStateOf(true) }
  var feedbackMessageIndex by remember { mutableIntStateOf(-1) }

  // Stores the heights of the items in the list, indexed by the item index.
  val itemHeights = remember { mutableStateMapOf<Int, Int>() }

  // Turn messages into a derived state to trigger updates when the list is updated.
  val currentMessages by rememberUpdatedState(messages)

  // Stores the height of the viewport in pixels.
  var viewportHeightPx by remember { mutableIntStateOf(0) }

  // Stores if the list is at the scrollable area's bottom.
  //
  // It will only be updated when the state holds for at least 500ms to improve user experience.
  var isAtBottom by remember { mutableStateOf(true) }
  LaunchedEffect(listState) {
    snapshotFlow {
        // Read the raw scroll state here
        !listState.canScrollForward
      }
      .collectLatest { rawAtBottom ->
        if (!rawAtBottom) {
          delay(500)
        }
        // Update the actual state.
        isAtBottom = rawAtBottom
      }
  }

  // Stores the index of the last user message as a derived state.
  val lastUserMessageIndex by
    remember(currentMessages) {
      derivedStateOf {
        currentMessages.indexOfLast { it is ChatMessageText && it.side == ChatSide.USER }
      }
    }

  // Stores the dynamic bottom padding required to push the last user message to the top edge of the
  // view.
  val dynamicBottomPadding by remember {
    derivedStateOf {
      if (lastUserMessageIndex == -1 || viewportHeightPx == 0) return@derivedStateOf 0.dp

      // Sum the heights of the last user message and everything below it.
      //
      // If the message immediately preceding the last user message is an image or audio,
      // include it in the height calculation by starting one index earlier.
      var bottomContentHeight = 0
      var startIndex = lastUserMessageIndex
      if (startIndex > 0) {
        val prevMessage = currentMessages.getOrNull(startIndex - 1)
        if (
          prevMessage != null &&
            prevMessage is ChatMessageImage
        ) {
          startIndex -= 1
        }
      }
      for (i in startIndex until currentMessages.size) {
        bottomContentHeight += itemHeights[i] ?: 0
      }

      // The padding required to push the last user message to the top.
      val paddingPx = maxOf(0, viewportHeightPx - bottomContentHeight)
      with(density) { paddingPx.toDp() }
    }
  }

  // Nested scroll connection to handle scrolling behavior.
  val nestedScrollConnection = remember {
    object : NestedScrollConnection {
      override fun onPreScroll(available: Offset, source: NestedScrollSource): Offset {
        // If downward scroll, clear the focus from any currently focused composable.
        // This is useful for dismissing software keyboards or hiding text input fields
        // when the user starts scrolling down a list.
        if (available.y > 0) {
          focusManager.clearFocus()
        }
        // Let LazyColumn handle the scroll
        return Offset.Zero
      }
    }
  }

  // Show the error dialog when the model initialization status is error.
  LaunchedEffect(modelInitStatus) {
    showErrorDialog = modelInitStatus is Model.InitializationStatus.Failed
  }

  // Scroll to the bottom when the last user message index changes (i.e. when a new user prompt is
  // sent).
  //
  // Due to the calculation of `dynamicBottomPadding`, the new user message will be positioned at
  // the top edge of the view when list scrolled all the way to the bottom.
  LaunchedEffect(lastUserMessageIndex) {
    if (lastUserMessageIndex != -1) {
      val unused = awaitFrame()
      scrollToBottom(
        listState = listState,
        animate = true,
        animationDurationMs = SCROLL_ANIMATION_DURATION_MS * 2,
      )
    }
  }

  Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.BottomCenter) {
    Column(
      modifier = modifier.padding(innerPadding).consumeWindowInsets(innerPadding).imePadding()
    ) {
      Box(
        contentAlignment = Alignment.BottomCenter,
        modifier =
          Modifier.weight(1f).onSizeChanged {
            // Update the viewport height when the size of the box changes.
            viewportHeightPx = it.height
          },
      ) {
        val cdChatPanel = appText(AppText.A11Y_CHAT_PANEL)
        Column(
          modifier =
            Modifier.fillMaxSize()
              .nestedScroll(nestedScrollConnection)
              .verticalScroll(state = listState)
              .semantics { contentDescription = cdChatPanel },
          verticalArrangement = Arrangement.Top,
        ) {
          messages.forEachIndexed { index, message ->
            var hAlign: Alignment.Horizontal = Alignment.End
            var backgroundColor: Color = MaterialTheme.customColors.userBubbleBgColor
            var hardCornerAtLeftOrRight = false
            var extraPaddingStart = 48.dp
            var extraPaddingEnd = 0.dp
            if (message.side == ChatSide.AGENT) {
              hAlign = Alignment.Start
              backgroundColor = MaterialTheme.customColors.agentBubbleBgColor
              hardCornerAtLeftOrRight = true
              extraPaddingStart = 0.dp
              if (
                message.type !== ChatMessageType.LOADING &&
                  message.type !== ChatMessageType.COLLAPSABLE_PROGRESS_PANEL
              ) {
                extraPaddingEnd = 48.dp
              }
              if (message.type == ChatMessageType.TEXT) {
                extraPaddingStart = 0.dp
                extraPaddingEnd = 0.dp
              }
            } else if (message.side == ChatSide.SYSTEM) {
              extraPaddingStart = 24.dp
              extraPaddingEnd = 24.dp
            }
            if (message.type == ChatMessageType.IMAGE) {
              backgroundColor = Color.Transparent
            }
            val bubbleBorderRadius = dimensionResource(R.dimen.chat_bubble_corner_radius)

            Column(
              modifier =
                Modifier.fillMaxWidth()
                  // Update the height of the item in the list when the size changes.
                  //
                  // Need to put this modifier here to get the correct size that includes the
                  // paddings.
                  .onSizeChanged { size ->
                    if (itemHeights[index] != size.height) {
                      itemHeights[index] = size.height
                    }
                  }
                  .padding(
                    start = 16.dp + extraPaddingStart,
                    end = 12.dp + extraPaddingEnd,
                    top = 6.dp,
                    bottom = 6.dp,
                  ),
              horizontalAlignment = hAlign,
            ) messageColumn@{
              // Sender row.
              var agentName = appText(task.agentName)
              if (message.accelerator.isNotEmpty()) {
                agentName = "$agentName on ${message.accelerator}"
              }
              if (!message.hideSenderLabel) {
                MessageSender(message = message, agentName = agentName)
              }

              // Message body.
              when (message) {
                // Loading.
                is ChatMessageLoading -> MessageBodyLoading(message = message)

                // Info.
                is ChatMessageInfo -> MessageBodyInfo(message = message)

                // Warning
                is ChatMessageWarning -> MessageBodyWarning(message = message)

                // Error
                is ChatMessageError -> MessageBodyError(message = message)

                // Config values change.
                is ChatMessageConfigValuesChange -> MessageBodyConfigUpdate(message = message)

                // Non-system messages.
                else -> {
                  // The bubble shape around the message body.
                  var messageBubbleModifier: Modifier = Modifier
                  // No bubble shape for agent response text messages.
                  val isAgentResponseText =
                    message.type == ChatMessageType.TEXT && message.side == ChatSide.AGENT
                  if (!message.disableBubbleShape && !isAgentResponseText) {
                    // Use a rounded rectangle clip for multi-image image message.
                    if (message is ChatMessageImage && message.bitmaps.size > 1) {
                      messageBubbleModifier = messageBubbleModifier.clip(RoundedCornerShape(6.dp))
                    }
                    // For other messages, use a bubble shape to clip.
                    else {
                      messageBubbleModifier =
                        messageBubbleModifier.clip(
                          MessageBubbleShape(
                            radius = bubbleBorderRadius,
                            hardCornerAtLeftOrRight = hardCornerAtLeftOrRight,
                          )
                        )
                    }
                    messageBubbleModifier = messageBubbleModifier.background(backgroundColor)
                  }
                  Box(modifier = messageBubbleModifier) {
                    when (message) {
                      // Assistant answer, with its source cards.
                      is ChatMessageAnswer ->
                        MessageBodyAnswer(
                          message = message,
                          inProgress = uiState.inProgress,
                          onCopyClicked = copyToClipboard,
                        )

                      // Text
                      is ChatMessageText ->
                        MessageBodyText(
                          message = message,
                          inProgress = uiState.inProgress,
                          horizontalPadding =
                            if (isAgentResponseText) {
                              0.dp
                            } else {
                              12.dp
                            },
                          onCopyClicked = copyToClipboard,
                        )

                      // Image
                      is ChatMessageImage -> {
                        MessageBodyImage(message = message, onImageClicked = onImageSelected)
                      }

                      // Collapsable progress panel.
                      is ChatMessageCollapsableProgressPanel ->
                        MessageBodyCollapsableProgressPanel(message = message)

                      // Thinking
                      is ChatMessageThinking ->
                        MessageBodyThinking(
                          thinkingText = message.content,
                          inProgress = message.inProgress,
                          onCopyClicked = copyToClipboard,
                        )

                      else -> {}
                    }
                  }

                  if (message.side == ChatSide.AGENT) {
                    Row(
                      verticalAlignment = Alignment.CenterVertically,
                      horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                      LatencyText(message = message)
                      if (message is ChatMessageText && !uiState.inProgress) {
                        IconButton(
                          onClick = { copyToClipboard(message.content) },
                          modifier = Modifier.size(28.dp),
                        ) {
                          Icon(
                            imageVector = Icons.Rounded.ContentCopy,
                            contentDescription = appText(AppText.COMMON_COPY),
                            tint = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.6f),
                            modifier = Modifier.size(18.dp),
                          )
                        }
                      }
                    }
                  } else if (message.side == ChatSide.USER) {
                    Row(
                      verticalAlignment = Alignment.CenterVertically,
                      horizontalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                      // Run again button.
                      if (selectedModel.showRunAgainButton) {
                        MessageActionButton(
                          label = appText(AppText.CHAT_RUN_AGAIN),
                          icon = Icons.Rounded.Refresh,
                          onClick = { onRunAgainClicked(selectedModel, message) },
                          enabled = !uiState.inProgress,
                        )
                      }
                    }
                  }
                }
              }
            }
          }

          // The spacer at the bottom to push the content up so that the last user message will be
          // positioned at the top edge of the view when the list is scrolled to the bottom.
          //
          // See how `dynamicBottomPadding` is calculated above.
          Spacer(modifier = Modifier.height(dynamicBottomPadding).fillMaxWidth())
        }

        SnackbarHost(hostState = snackbarHostState, modifier = Modifier.padding(vertical = 4.dp))

        // Show empty state.
        if (messages.isEmpty()) {
          emptyStateComposable(selectedModel)
        }
        // Loading screen when model is initialized for that first time.
        val isFirstInitializing =
          modelInitStatus is Model.InitializationStatus.Initializing &&
            modelManagerViewModel.isFirstInitialization(selectedModel)
        Column(
          horizontalAlignment = Alignment.CenterHorizontally,
          verticalArrangement = Arrangement.Center,
        ) {
          AnimatedVisibility(
            isFirstInitializing,
            enter = fadeIn() + scaleIn(initialScale = 0.9f),
            exit = fadeOut() + scaleOut(targetScale = 0.9f),
          ) {
            Box(modifier = Modifier.background(MaterialTheme.colorScheme.surface).fillMaxSize()) {
              Column(
                modifier =
                  Modifier.align(Alignment.Center)
                    .verticalScroll(rememberScrollState())
                    .padding(24.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(8.dp),
              ) {
                RotationalLoader(size = 32.dp)
                Text(
                  appText(AppText.CHAT_INITIALIZING_TITLE),
                  style =
                    MaterialTheme.typography.headlineLarge.copy(
                      fontSize = 24.sp,
                      fontWeight = FontWeight.Bold,
                    ),
                )
                Text(
                  appText(AppText.CHAT_INITIALIZING_CONTENT),
                  style = MaterialTheme.typography.bodyMedium,
                  color = MaterialTheme.colorScheme.onSurfaceVariant,
                  textAlign = TextAlign.Center,
                )
                LoadingTips(modifier = Modifier.fillMaxWidth().padding(top = 24.dp))
              }
            }
          }
        }

        // "Scroll to bottom" button, only shown when the list is not at the bottom.
        Column(
          modifier =
            Modifier.align(alignment = Alignment.BottomCenter)
              .fillMaxWidth()
              .padding(bottom = 4.dp),
          horizontalAlignment = Alignment.CenterHorizontally,
        ) {
          ScrollToBottomButton(
            isAtBottom = isAtBottom,
            onClick = { scope.launch { scrollToBottom(listState, animate = true) } },
          )
        }
      }

      val contextCompactionFailedMsg = appText(AppText.CHAT_CONTEXT_COMPACTION_FAILED)

      val contextCompactEnabled = Config.isContextCompactEnabled()
      val contextCompactionStatus =
        if (contextCompactEnabled) {
          uiState.contextCompactionStatusByModel[selectedModel.name] ?: ContextCompactionStatus.IDLE
        } else {
          ContextCompactionStatus.IDLE
        }
      val isContextLimitReached =
        contextCompactEnabled &&
          (contextCompactionStatus == ContextCompactionStatus.TOKEN_LIMIT_REACHED ||
            contextCompactionStatus == ContextCompactionStatus.COMPACTING)

      if (contextCompactEnabled) {
        val isAutoCompactEnabled =
          uiState.autoCompactByModel[selectedModel.name]
            ?: viewModel.isAutoCompactEnabled(selectedModel)

        ContextCompactionBanner(
          status = contextCompactionStatus,
          initialDefaultToBehavior = isAutoCompactEnabled,
          onDefaultToBehaviorChanged = { defaultToBehavior ->
            viewModel.setAutoCompact(selectedModel, defaultToBehavior)
            modelManagerViewModel.updateConfigValuesUpdateTrigger()
          },
          onCompressClicked = { defaultToBehavior ->
            viewModel.setAutoCompact(selectedModel, defaultToBehavior)
            modelManagerViewModel.updateConfigValuesUpdateTrigger()
            viewModel.compactContext(
              model = selectedModel,
              taskId = task.id,
              triggerType = ContextCompactionTriggerType.MANUAL,
              onError = { customErrorMessage = contextCompactionFailedMsg },
            )
          },
          onNewChatClicked = {
            viewModel.setContextCompactionStatus(selectedModel, ContextCompactionStatus.IDLE)
            onNewChatClicked()
          },
          onDismissClicked = {
            viewModel.setContextCompactionStatus(selectedModel, ContextCompactionStatus.IDLE)
          },
        )
      }

      LowBatteryWarning(modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp))

      MessageInputText(
        task = task,
        curMessage = curMessage,
        inProgress = uiState.inProgress,
        isResettingSession = uiState.isResettingSession,
        modelPreparing = uiState.preparing,
        modelInitializing = modelInitStatus is Model.InitializationStatus.Initializing,
        textFieldPlaceHolder = task.textInputPlaceHolder,
        onValueChanged = { curMessage = it },
        onSendMessage = {
          onSendMessage(selectedModel, it)
          curMessage = ""
          // Hide software keyboard.
          focusManager.clearFocus()
        },
        onStopButtonClicked = onStopButtonClicked,
        showStopButtonWhenInProgress = showStopButtonInInputWhenInProgress,
        isContextLimitReached = isContextLimitReached,
      )
    }
  }

  // Error dialog.
  if (showErrorDialog || customErrorMessage != null) {
    val initErrorMessage =
      (modelInitStatus as? Model.InitializationStatus.Failed)?.error?.message ?: ""
    ErrorDialog(
      error = customErrorMessage ?: initErrorMessage,
      onDismiss = {
        if (customErrorMessage != null) {
          customErrorMessage = null
        } else {
          showErrorDialog = false
        }
      },
    )
  }
}

private suspend fun scrollToBottom(
  listState: ScrollState,
  animate: Boolean = false,
  animationDurationMs: Int = SCROLL_ANIMATION_DURATION_MS,
) {
  if (animate) {
    listState.animateScrollTo(
      listState.maxValue,
      animationSpec = tween(durationMillis = animationDurationMs, easing = FastOutSlowInEasing),
    )
  } else {
    listState.scrollTo(listState.maxValue)
  }
}
