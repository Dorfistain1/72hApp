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

import android.graphics.Bitmap
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Check
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.vector.ImageVector
import cz.app72h.asistent.data.Model
import com.google.ai.edge.litertlm.Message
import kotlinx.coroutines.sync.Mutex

private const val TAG = "AGChatMessage"

enum class ChatMessageType {
  INFO,
  WARNING,
  ERROR,
  TEXT,
  IMAGE,
  LOADING,
  CONFIG_VALUES_CHANGE,
  COLLAPSABLE_PROGRESS_PANEL,
  THINKING,
}

enum class ChatSide {
  USER,
  AGENT,
  SYSTEM,
}

/** Base class for a chat message. */
open class ChatMessage(
  open val type: ChatMessageType,
  open val side: ChatSide,
  open val latencyMs: Float = -1f,
  open val accelerator: String = "",
  open val hideSenderLabel: Boolean = false,
  open val disableBubbleShape: Boolean = false,
) {

  open fun clone(): ChatMessage {
    val cloned =
      ChatMessage(
        type = type,
        side = side,
        latencyMs = latencyMs,
        accelerator = accelerator,
        hideSenderLabel = hideSenderLabel,
        disableBubbleShape = disableBubbleShape,
      )
    return cloned
  }
}

/** Chat message for showing loading status. */
class ChatMessageLoading(
  var extraProgressLabel: String = "",
  override val accelerator: String = "",
) : ChatMessage(type = ChatMessageType.LOADING, side = ChatSide.AGENT, accelerator = accelerator) {
  override fun clone(): ChatMessageLoading {
    return ChatMessageLoading(extraProgressLabel = extraProgressLabel, accelerator = accelerator)
  }
}

/** Chat message for info (help). */
class ChatMessageInfo(val content: String) :
  ChatMessage(type = ChatMessageType.INFO, side = ChatSide.SYSTEM)

/** Chat message for warning message. */
class ChatMessageWarning(val content: String) :
  ChatMessage(type = ChatMessageType.WARNING, side = ChatSide.SYSTEM)

/** Chat message for error message. */
class ChatMessageError(val content: String) :
  ChatMessage(type = ChatMessageType.ERROR, side = ChatSide.SYSTEM)

/** Chat message for config values change. */
class ChatMessageConfigValuesChange(
  val model: Model,
  val oldValues: Map<String, Any>,
  val newValues: Map<String, Any>,
) : ChatMessage(type = ChatMessageType.CONFIG_VALUES_CHANGE, side = ChatSide.SYSTEM)

/** Chat message for plain text. */
open class ChatMessageText(
  val content: String,
  override val side: ChatSide,
  // Negative numbers will hide the latency display.
  override val latencyMs: Float = 0f,
  val isMarkdown: Boolean = true,

  override val accelerator: String = "",
  override val hideSenderLabel: Boolean = false,
  var data: Any? = null,
) :
  ChatMessage(
    type = ChatMessageType.TEXT,
    side = side,
    latencyMs = latencyMs,
    accelerator = accelerator,
    hideSenderLabel = hideSenderLabel,
  ) {
  override fun clone(): ChatMessageText {
    val cloned =
      ChatMessageText(
        content = content,
        side = side,
        latencyMs = latencyMs,
        accelerator = accelerator,
        isMarkdown = isMarkdown,
        hideSenderLabel = hideSenderLabel,
        data = data,
      )
    return cloned
  }
}

/**
 * A finished Assistant answer: its text plus the Knowledge Cards it is based on. The cards'
 * images are shown with it; a Guess (no source card) is shown with a warning.
 */
class ChatMessageAnswer(
  content: String,
  val sourceCardIds: List<String>,
  val isGuess: Boolean,
  latencyMs: Float = -1f,
  accelerator: String = "",
) :
  ChatMessageText(
    content = content,
    side = ChatSide.AGENT,
    latencyMs = latencyMs,
    accelerator = accelerator,
  ) {
  override fun clone(): ChatMessageAnswer =
    ChatMessageAnswer(
      content = content,
      sourceCardIds = sourceCardIds,
      isGuess = isGuess,
      latencyMs = latencyMs,
      accelerator = accelerator,
    )
}

/** Chat message for images. */
class ChatMessageImage(
  val bitmaps: List<Bitmap>,
  val imageBitMaps: List<ImageBitmap>,
  val maxSize: Int = 200,
  override val side: ChatSide,
  override val latencyMs: Float = 0f,
  override val accelerator: String = "",
  override val hideSenderLabel: Boolean = false,
  /**
   * Caches the local absolute file paths to avoid redundant PNG compressions across session
   * updates.
   */
  var persistedPaths: List<String>? = null,
) :
  ChatMessage(
    type = ChatMessageType.IMAGE,
    side = side,
    latencyMs = latencyMs,
    accelerator = accelerator,
    hideSenderLabel = hideSenderLabel,
  ) {
  /** Mutex guarding [persistedPaths] initialization during concurrent serialization. */
  internal val persistenceMutex = Mutex()

  override fun clone(): ChatMessageImage {
    return ChatMessageImage(
      bitmaps = bitmaps.toList(),
      imageBitMaps = imageBitMaps.toList(),
      side = side,
      latencyMs = latencyMs,
      accelerator = accelerator,
      hideSenderLabel = hideSenderLabel,
      persistedPaths = persistedPaths?.toList(),
    )
  }
}

data class ProgressPanelItem(val title: String, val description: String)

enum class LogMessageLevel {
  Info,
  Warning,
  Error,
}

data class LogMessage(
  val level: LogMessageLevel = LogMessageLevel.Info,
  val source: String = "",
  val lineNumber: Int = -1,
  val message: String = "",
)

/** Chat message for showing a collapsable progress panel. */
class ChatMessageCollapsableProgressPanel(
  val title: String,
  val inProgress: Boolean,
  override val accelerator: String,
  val doneIcon: ImageVector = Icons.Rounded.Check,
  val items: List<ProgressPanelItem> = listOf(),
  val logMessages: List<LogMessage> = listOf(),
  val customData: Any? = null,
) :
  ChatMessage(
    type = ChatMessageType.COLLAPSABLE_PROGRESS_PANEL,
    side = ChatSide.AGENT,
    accelerator = accelerator,
  ) {
  override fun clone(): ChatMessageCollapsableProgressPanel {
    return ChatMessageCollapsableProgressPanel(
      title = title,
      inProgress = inProgress,
      accelerator = accelerator,
      doneIcon = doneIcon,
      items = items.toList(),
      logMessages = logMessages.toList(),
      customData = customData,
    )
  }
}

/** Chat message for showcasing a thought process. */
class ChatMessageThinking(
  val content: String,
  val inProgress: Boolean,
  override val side: ChatSide = ChatSide.AGENT,
  override val hideSenderLabel: Boolean = false,
  override val accelerator: String = "",
) :
  ChatMessage(
    type = ChatMessageType.THINKING,
    side = side,
    hideSenderLabel = hideSenderLabel,
    disableBubbleShape = true,
    accelerator = accelerator,
  ) {
  override fun clone(): ChatMessageThinking {
    return ChatMessageThinking(
      content = content,
      inProgress = inProgress,
      side = side,
      hideSenderLabel = hideSenderLabel,
      accelerator = accelerator,
    )
  }
}

fun convertToLitertMessage(chatMessage: ChatMessage): Message? {
  if (chatMessage is ChatMessageText) {
    return when (chatMessage.side) {
      ChatSide.USER -> Message.user(chatMessage.content)
      ChatSide.AGENT -> Message.model(chatMessage.content)
      ChatSide.SYSTEM -> null
    }
  }
  return null
}
