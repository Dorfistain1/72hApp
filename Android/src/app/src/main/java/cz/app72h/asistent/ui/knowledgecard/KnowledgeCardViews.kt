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

package cz.app72h.asistent.ui.knowledgecard

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.Image
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import cz.app72h.asistent.core.CardImage
import cz.app72h.asistent.core.KnowledgeCard
import cz.app72h.asistent.core.ShownSource
import cz.app72h.asistent.core.needTexts
import cz.app72h.asistent.data.KnowledgeBaseRepository
import cz.app72h.asistent.ui.common.MarkdownText
import cz.app72h.asistent.ui.text.AppText
import cz.app72h.asistent.ui.text.appText

/** The Knowledge Base for views that show Knowledge Cards; null where none is provided. */
val LocalKnowledgeBaseRepository = staticCompositionLocalOf<KnowledgeBaseRepository?> { null }

/** A Knowledge Card image with its description, in the Citizen's language. */
@Composable
fun KnowledgeCardImage(image: CardImage, repository: KnowledgeBaseRepository) {
  val bitmap = remember(image.id) { repository.loadImage(image.id) } ?: return
  val description =
    repository.knowledgeBase.resolve(image.descriptions, repository.citizenLanguage())?.value
  Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
    Image(
      bitmap = bitmap,
      contentDescription = description,
      contentScale = ContentScale.Fit,
      modifier = Modifier.fillMaxWidth().heightIn(max = 280.dp).clip(RoundedCornerShape(8.dp)),
    )
    if (description != null) {
      Text(
        description,
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
      )
    }
  }
}

/**
 * The whole Knowledge Card with its texts for the Citizen's confirmed Needs and its Sources, opened
 * from an answer's source link or the Tips reader.
 */
@Composable
fun KnowledgeCardDialog(
  card: KnowledgeCard,
  repository: KnowledgeBaseRepository,
  onDismiss: () -> Unit,
) {
  val kb = repository.knowledgeBase
  val localized = kb.cardVersion(card, repository.citizenLanguage())
  val version = localized.value
  val needIds by repository.confirmedNeedIds.collectAsState(initial = emptySet())
  val needTexts = kb.needTexts(localized, needIds)
  Dialog(
    onDismissRequest = onDismiss,
    properties = DialogProperties(usePlatformDefaultWidth = false),
  ) {
    Surface(modifier = Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.surface) {
      Column(
        modifier =
          Modifier.systemBarsPadding().verticalScroll(rememberScrollState()).padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
      ) {
        Text(version.title, style = MaterialTheme.typography.headlineSmall)
        MarkdownText(text = version.body)
        // The card's texts for the Citizen's confirmed Needs, each a section under the Need's name.
        // A heading like the card's own, as the Assistant gets it too.
        for (needText in needTexts) {
          MarkdownText(text = "## ${needText.needName}\n\n${needText.text}")
        }
        for (image in kb.imagesOf(card)) KnowledgeCardImage(image, repository)
        KnowledgeCardSources(kb.sourcesOf(listOf(card), repository.citizenLanguage()))
        TextButton(onClick = onDismiss, modifier = Modifier.align(Alignment.End)) {
          Text(appText(AppText.KNOWLEDGE_CARD_CLOSE))
        }
      }
    }
  }
}

/**
 * Where guidance comes from: each Source by its label, one with a web address as a link that opens
 * the browser, with a note that it needs an internet connection. Nothing when there are none.
 */
@Composable
fun KnowledgeCardSources(sources: List<ShownSource>, modifier: Modifier = Modifier) {
  if (sources.isEmpty()) return
  val context = LocalContext.current
  Column(modifier = modifier, verticalArrangement = Arrangement.spacedBy(4.dp)) {
    Text(
      appText(AppText.KNOWLEDGE_CARD_SOURCES),
      style = MaterialTheme.typography.labelLarge,
      color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
    for (source in sources) {
      val url = source.url
      if (url == null) {
        Text(source.label, style = MaterialTheme.typography.bodySmall)
      } else {
        Text(
          source.label,
          style = MaterialTheme.typography.bodySmall,
          color = MaterialTheme.colorScheme.primary,
          textDecoration = TextDecoration.Underline,
          modifier =
            Modifier.fillMaxWidth()
              .heightIn(min = 48.dp)
              .clickable {
                try {
                  context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                } catch (e: ActivityNotFoundException) {
                  // No browser: the label still says where the guidance comes from.
                }
              }
              .padding(vertical = 12.dp),
        )
      }
    }
    if (sources.any { it.url != null }) {
      Text(
        appText(AppText.KNOWLEDGE_CARD_SOURCES_NEED_INTERNET),
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
      )
    }
  }
}
