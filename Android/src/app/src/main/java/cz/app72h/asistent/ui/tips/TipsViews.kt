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

package cz.app72h.asistent.ui.tips

import androidx.compose.animation.Crossfade
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material3.Card
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import cz.app72h.asistent.core.CardVersion
import cz.app72h.asistent.core.KnowledgeCard
import cz.app72h.asistent.core.tipsReaderCards
import cz.app72h.asistent.ui.aboutme.AboutMeDialog
import cz.app72h.asistent.ui.common.LowBatteryWarning
import cz.app72h.asistent.ui.common.MarkdownText
import cz.app72h.asistent.ui.emergency.EmergencyNumbersButton
import cz.app72h.asistent.ui.knowledgecard.KnowledgeCardDialog
import cz.app72h.asistent.ui.knowledgecard.LocalKnowledgeBaseRepository
import cz.app72h.asistent.ui.sync.ReleaseUpdateBadge
import cz.app72h.asistent.ui.text.AppText
import cz.app72h.asistent.ui.text.LocalAppTexts
import cz.app72h.asistent.ui.text.appText
import kotlin.random.Random
import kotlinx.coroutines.delay

/** How long each Tip stays on the loading screen; long enough to read a short card. */
private const val TIP_DURATION_MS = 12_000L

/**
 * The Tips reader of a Tips-only phone: every Knowledge Card, Tips first, searchable as plain text
 * ([tipsReaderCards]). A card opens whole, with its images. Everything is in the APK, so it works
 * without internet. "About Me" lets the Citizen tick their Needs, whose texts the cards then show;
 * nothing is ticked for them, since a Tips-only phone has no embedding model. "Advanced" opens
 * Preparation's model choice, for a Citizen who wants the Assistant anyway.
 */
@Composable
fun TipsReaderScreen(onAdvancedClicked: () -> Unit) {
  val repository = LocalKnowledgeBaseRepository.current ?: return
  val kb = repository.knowledgeBase
  val language = LocalAppTexts.current.citizenLanguage
  var query by rememberSaveable { mutableStateOf("") }
  val cards = remember(kb, query, language) { tipsReaderCards(kb, query, language) }
  var openCardId by rememberSaveable { mutableStateOf<String?>(null) }
  var showAboutMe by rememberSaveable { mutableStateOf(false) }

  Surface(modifier = Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.surface) {
    Column(modifier = Modifier.safeDrawingPadding()) {
      // Above the list, so it never scrolls away.
      Column(
        modifier = Modifier.padding(start = 24.dp, end = 24.dp, top = 16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
      ) {
        EmergencyNumbersButton(modifier = Modifier.fillMaxWidth())
        LowBatteryWarning(modifier = Modifier.fillMaxWidth())
        // prod only: a postponed Release.
        ReleaseUpdateBadge(repository, modifier = Modifier.align(Alignment.End))
      }
      LazyColumn(
        modifier = Modifier.weight(1f),
        contentPadding = PaddingValues(24.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
      ) {
        item { Text(appText(AppText.TIPS_TITLE), style = MaterialTheme.typography.headlineSmall) }
        item { Text(appText(AppText.TIPS_INTRO), style = MaterialTheme.typography.bodyLarge) }
        item {
          OutlinedTextField(
            value = query,
            onValueChange = { query = it },
            placeholder = { Text(appText(AppText.TIPS_SEARCH)) },
            leadingIcon = { Icon(Icons.Rounded.Search, contentDescription = null) },
            singleLine = true,
            modifier = Modifier.fillMaxWidth(),
          )
        }
        if (cards.isEmpty()) {
          item {
            Text(appText(AppText.TIPS_NO_RESULTS), style = MaterialTheme.typography.bodyLarge)
          }
        }
        items(cards, key = { it.id }) { card ->
          CardItem(
            card = card,
            version = kb.cardVersion(card, language).value,
            onClick = { openCardId = card.id })
        }
        item {
          Column {
            TextButton(onClick = { showAboutMe = true }) { Text(appText(AppText.ABOUT_ME_TITLE)) }
            TextButton(onClick = onAdvancedClicked) { Text(appText(AppText.PREPARATION_ADVANCED)) }
          }
        }
      }
    }
  }

  kb.cards
    .firstOrNull { it.id == openCardId }
    ?.let { KnowledgeCardDialog(card = it, repository = repository, onDismiss = { openCardId = null }) }
  if (showAboutMe) AboutMeDialog(model = null, onDismissed = { showAboutMe = false })
}

@Composable
private fun CardItem(card: KnowledgeCard, version: CardVersion, onClick: () -> Unit) {
  Card(onClick = onClick, modifier = Modifier.fillMaxWidth()) {
    Column(
      modifier = Modifier.padding(16.dp),
      verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
      if (card.isTip) {
        Text(
          appText(AppText.TIPS_TIP),
          style = MaterialTheme.typography.labelMedium,
          color = MaterialTheme.colorScheme.primary,
        )
      }
      Text(version.title, style = MaterialTheme.typography.titleMedium)
      if (card.folder.isNotEmpty()) {
        Text(
          card.folder.joinToString(" / "),
          style = MaterialTheme.typography.bodySmall,
          color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
      }
    }
  }
}

/**
 * The Tips of the Knowledge Base, one at a time, changing every [TIP_DURATION_MS]; shown while the
 * model loads. Starts at a random Tip, so a Citizen who opens the app often sees different ones.
 */
@Composable
fun LoadingTips(modifier: Modifier = Modifier) {
  val kb = LocalKnowledgeBaseRepository.current?.knowledgeBase ?: return
  val tips = kb.tips
  if (tips.isEmpty()) return
  val language = LocalAppTexts.current.citizenLanguage
  var index by remember { mutableIntStateOf(Random.nextInt(tips.size)) }
  LaunchedEffect(tips) {
    while (true) {
      delay(TIP_DURATION_MS)
      index = (index + 1) % tips.size
    }
  }

  Column(modifier = modifier, verticalArrangement = Arrangement.spacedBy(8.dp)) {
    Text(
      appText(AppText.CHAT_LOADING_TIP),
      style = MaterialTheme.typography.labelLarge,
      color = MaterialTheme.colorScheme.primary,
    )
    // The Tips may change under a running rotation, e.g. after a Sync.
    Crossfade(targetState = tips[index % tips.size], label = "tip") { tip ->
      val version = kb.cardVersion(tip, language).value
      Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(
          version.title,
          style = MaterialTheme.typography.titleMedium,
          fontWeight = FontWeight.SemiBold,
        )
        MarkdownText(text = version.body, smallFontSize = true)
      }
    }
  }
}
