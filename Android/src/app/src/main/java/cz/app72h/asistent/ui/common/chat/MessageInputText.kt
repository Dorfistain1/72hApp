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

import androidx.annotation.StringRes
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Send
import androidx.compose.material.icons.rounded.Stop
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextField
import androidx.compose.material3.TextFieldDefaults
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import cz.app72h.asistent.R
import cz.app72h.asistent.data.Task
import cz.app72h.asistent.ui.common.getTaskIconColor
import cz.app72h.asistent.ui.theme.bodyLargeNarrow

/**
 * Text-only input for composing a chat message: a text field and a send button, which turns into a
 * stop button while an answer is being generated.
 */
@Composable
fun MessageInputText(
  task: Task,
  curMessage: String,
  isResettingSession: Boolean,
  inProgress: Boolean,
  modelInitializing: Boolean,
  @StringRes textFieldPlaceHolderRes: Int,
  onValueChanged: (String) -> Unit,
  onSendMessage: (List<ChatMessage>) -> Unit,
  modelPreparing: Boolean = false,
  onStopButtonClicked: () -> Unit = {},
  showStopButtonWhenInProgress: Boolean = false,
  isContextLimitReached: Boolean = false,
) {
  Box(contentAlignment = Alignment.Center, modifier = Modifier.heightIn(min = 76.dp)) {
    Row(
      modifier =
        Modifier.padding(horizontal = 12.dp)
          .padding(vertical = 8.dp)
          .border(1.dp, MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(16.dp)),
      verticalAlignment = Alignment.CenterVertically,
    ) {
      val cdPromptInput = stringResource(R.string.cd_prompt_input_text_field)
      TextField(
        value = curMessage,
        minLines = 1,
        maxLines = 3,
        onValueChange = onValueChanged,
        enabled = !isResettingSession && !modelInitializing,
        colors =
          TextFieldDefaults.colors(
            unfocusedContainerColor = Color.Transparent,
            focusedContainerColor = Color.Transparent,
            focusedIndicatorColor = Color.Transparent,
            unfocusedIndicatorColor = Color.Transparent,
            disabledIndicatorColor = Color.Transparent,
            disabledContainerColor = Color.Transparent,
          ),
        textStyle = bodyLargeNarrow,
        modifier = Modifier.weight(1f).semantics { contentDescription = cdPromptInput },
        placeholder = { Text(stringResource(textFieldPlaceHolderRes)) },
      )

      if (inProgress && showStopButtonWhenInProgress) {
        if (!modelInitializing && !modelPreparing) {
          IconButton(
            onClick = onStopButtonClicked,
            colors =
              IconButtonDefaults.iconButtonColors(
                containerColor = MaterialTheme.colorScheme.secondaryContainer
              ),
          ) {
            Icon(
              Icons.Rounded.Stop,
              contentDescription = stringResource(R.string.cd_stop_icon),
              tint = MaterialTheme.colorScheme.primary,
            )
          }
        }
      } else {
        IconButton(
          enabled =
            !inProgress && !isResettingSession && !isContextLimitReached && curMessage.isNotBlank(),
          onClick = {
            onSendMessage(listOf(ChatMessageText(content = curMessage.trim(), side = ChatSide.USER)))
          },
          colors =
            IconButtonDefaults.iconButtonColors(
              containerColor = getTaskIconColor(task = task),
              disabledContainerColor = getTaskIconColor(task = task).copy(alpha = 0.3f),
            ),
        ) {
          Icon(
            Icons.AutoMirrored.Rounded.Send,
            contentDescription = stringResource(R.string.cd_send_prompt_icon),
            modifier = Modifier.offset(x = 2.dp),
            tint = Color.White,
          )
        }
      }
      Spacer(modifier = Modifier.width(8.dp))
    }
  }
}
