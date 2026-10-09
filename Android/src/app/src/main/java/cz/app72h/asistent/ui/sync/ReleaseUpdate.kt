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

package cz.app72h.asistent.ui.sync

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CloudDownload
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import cz.app72h.asistent.core.ReleaseOffer
import cz.app72h.asistent.core.SyncResult
import cz.app72h.asistent.data.KnowledgeBaseRepository
import cz.app72h.asistent.ui.text.AppText
import cz.app72h.asistent.ui.text.appText
import kotlinx.coroutines.launch

/**
 * prod: at launch, checks for a newer Release and asks once whether to download it. "Later" (or a
 * failed download) leaves only the quiet [ReleaseUpdateBadge]. Place it once, at the root of the UI.
 */
@Composable
fun ReleaseUpdateOnLaunch(repository: KnowledgeBaseRepository) {
  var open by remember { mutableStateOf(false) }
  LaunchedEffect(Unit) {
    repository.checkForRelease()
    open = repository.releaseOffer.value is ReleaseOffer.Ask
  }
  if (open) ReleaseUpdateDialog(repository, onClosed = { open = false })
}

/** prod: a badge while a postponed Release waits; tapping it asks again. Nothing otherwise. */
@Composable
fun ReleaseUpdateBadge(repository: KnowledgeBaseRepository, modifier: Modifier = Modifier) {
  val offer by repository.releaseOffer.collectAsState()
  var open by remember { mutableStateOf(false) }
  if (offer !is ReleaseOffer.Badge && !open) return
  IconButton(onClick = { open = true }, modifier = modifier) {
    BadgedBox(badge = { Badge() }) {
      Icon(
        imageVector = Icons.Rounded.CloudDownload,
        contentDescription = appText(AppText.RELEASE_UPDATE_BADGE),
        tint = MaterialTheme.colorScheme.onSurface,
        modifier = Modifier.size(20.dp),
      )
    }
  }
  if (open) ReleaseUpdateDialog(repository, onClosed = { open = false })
}

private enum class Phase {
  ASKING,
  DOWNLOADING,
  DONE,
  FAILED,
}

/**
 * Asks whether to download the newer Release, and downloads it. A failed download keeps the
 * Knowledge Base the phone had (Sync swaps it only once everything has arrived and checked out).
 */
@Composable
private fun ReleaseUpdateDialog(repository: KnowledgeBaseRepository, onClosed: () -> Unit) {
  val scope = rememberCoroutineScope()
  var phase by remember { mutableStateOf(Phase.ASKING) }
  /** Closing without the new Release: from now on only the badge shows it. */
  val later = {
    repository.postponeRelease()
    onClosed()
  }

  AlertDialog(
    onDismissRequest = {
      when (phase) {
        Phase.DOWNLOADING -> {}
        Phase.DONE -> onClosed()
        Phase.ASKING,
        Phase.FAILED -> later()
      }
    },
    icon = { Icon(Icons.Rounded.CloudDownload, contentDescription = null) },
    title = { Text(appText(AppText.RELEASE_UPDATE_TITLE)) },
    text = {
      Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(
          appText(
            when (phase) {
              Phase.ASKING -> AppText.RELEASE_UPDATE_MESSAGE
              Phase.DOWNLOADING -> AppText.RELEASE_UPDATING
              Phase.DONE -> AppText.RELEASE_UPDATED
              Phase.FAILED -> AppText.RELEASE_UPDATE_FAILED
            }
          ),
          color =
            if (phase == Phase.FAILED) MaterialTheme.colorScheme.error
            else MaterialTheme.colorScheme.onSurfaceVariant,
        )
        if (phase == Phase.DOWNLOADING) LinearProgressIndicator()
      }
    },
    confirmButton = {
      when (phase) {
        Phase.ASKING ->
          TextButton(
            onClick = {
              phase = Phase.DOWNLOADING
              scope.launch {
                phase =
                  when (repository.sync()) {
                    is SyncResult.NewKnowledgeBase,
                    SyncResult.UpToDate -> Phase.DONE
                    is SyncResult.Failed -> Phase.FAILED
                  }
              }
            }
          ) {
            Text(appText(AppText.COMMON_DOWNLOAD))
          }
        Phase.DOWNLOADING -> {}
        Phase.DONE -> TextButton(onClick = onClosed) { Text(appText(AppText.COMMON_OK)) }
        Phase.FAILED -> TextButton(onClick = later) { Text(appText(AppText.COMMON_CLOSE)) }
      }
    },
    dismissButton = {
      if (phase == Phase.ASKING) {
        TextButton(onClick = later) { Text(appText(AppText.RELEASE_UPDATE_LATER)) }
      }
    },
  )
}
