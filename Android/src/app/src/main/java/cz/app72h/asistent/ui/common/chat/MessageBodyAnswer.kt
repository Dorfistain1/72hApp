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

package cz.app72h.asistent.ui.common.chat

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Article
import androidx.compose.material.icons.rounded.Warning
import androidx.compose.material3.AssistChip
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.unit.dp
import cz.app72h.asistent.core.KnowledgeCard
import cz.app72h.asistent.ui.knowledgecard.KnowledgeCardDialog
import cz.app72h.asistent.ui.knowledgecard.KnowledgeCardImage
import cz.app72h.asistent.ui.knowledgecard.KnowledgeCardSources
import cz.app72h.asistent.ui.knowledgecard.LocalKnowledgeBaseRepository
import cz.app72h.asistent.ui.text.AppText
import cz.app72h.asistent.ui.text.appText
import cz.app72h.asistent.ui.theme.customColors

/**
 * An Assistant answer: the text, then the images of its source cards, a link to each source card
 * and the cards' Sources. A Guess is shown inside a red warning box instead; it has no source cards,
 * so no Sources.
 */
@Composable
fun MessageBodyAnswer(
  message: ChatMessageAnswer,
  inProgress: Boolean,
  onCopyClicked: (String) -> Unit = {},
) {
  val repository = LocalKnowledgeBaseRepository.current
  var openCard by remember { mutableStateOf<KnowledgeCard?>(null) }

  val text: @Composable () -> Unit = {
    MessageBodyText(
      message = message,
      inProgress = inProgress,
      horizontalPadding = 0.dp,
      onCopyClicked = onCopyClicked,
    )
  }

  Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
    if (message.isGuess) {
      val shape = RoundedCornerShape(12.dp)
      val red = MaterialTheme.customColors.errorTextColor
      Column(
        modifier =
          Modifier.clip(shape)
            .background(MaterialTheme.customColors.errorContainerColor)
            .border(width = 2.dp, color = red, shape = shape)
            .padding(horizontal = 12.dp, vertical = 8.dp)
      ) {
        Row(
          verticalAlignment = Alignment.CenterVertically,
          horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
          Icon(Icons.Rounded.Warning, contentDescription = null, tint = red)
          Text(
            appText(AppText.ANSWER_GUESS_WARNING),
            style = MaterialTheme.typography.labelLarge,
            color = red,
          )
        }
        text()
      }
    } else {
      text()
    }

    if (repository == null) return@Column
    val kb = repository.knowledgeBase
    // A card removed from the Knowledge Base since the answer was given is no longer shown.
    val cards = message.sourceCardIds.mapNotNull { id -> kb.cards.firstOrNull { it.id == id } }
    for (image in cards.flatMap { kb.imagesOf(it) }.distinctBy { it.id }) {
      KnowledgeCardImage(image, repository)
    }
    for (card in cards) {
      AssistChip(
        onClick = { openCard = card },
        label = {
          Text(
            appText(
              AppText.ANSWER_SOURCE,
              "title" to kb.cardVersion(card, repository.citizenLanguage()).value.title,
            )
          )
        },
        leadingIcon = {
          Icon(
            Icons.AutoMirrored.Rounded.Article,
            contentDescription = null,
            modifier = Modifier.size(18.dp),
          )
        },
      )
    }
    KnowledgeCardSources(kb.sourcesOf(cards, repository.citizenLanguage()))
  }

  openCard?.let { card ->
    if (repository != null) {
      KnowledgeCardDialog(card = card, repository = repository, onDismiss = { openCard = null })
    }
  }
}
