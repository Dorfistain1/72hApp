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

import android.text.format.DateUtils
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Sync
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import cz.app72h.asistent.R
import cz.app72h.asistent.core.SyncResult
import cz.app72h.asistent.core.shortHash
import cz.app72h.asistent.data.KnowledgeBaseRepository
import kotlinx.coroutines.launch

/** The team's build Syncs the Draft. */
val draftSync: DraftSync? = DevDraftSync

private object DevDraftSync : DraftSync {
  @Composable
  override fun Button(repository: KnowledgeBaseRepository) {
    var open by remember { mutableStateOf(false) }
    IconButton(onClick = { open = true }) {
      Icon(
        imageVector = Icons.Rounded.Sync,
        contentDescription = stringResource(R.string.draft_sync_title),
        tint = MaterialTheme.colorScheme.onSurface,
        modifier = Modifier.size(20.dp),
      )
    }
    if (open) DraftSyncDialog(repository, onDismissed = { open = false })
  }
}

/**
 * Shows which Draft the phone has and Syncs the Studio's current one. Team-facing, so its wording
 * is English string resources, not App Texts.
 */
@Composable
private fun DraftSyncDialog(repository: KnowledgeBaseRepository, onDismissed: () -> Unit) {
  val context = LocalContext.current
  val scope = rememberCoroutineScope()
  val synced by repository.synced.collectAsState()
  var syncing by remember { mutableStateOf(false) }
  var result by remember { mutableStateOf<SyncResult?>(null) }

  AlertDialog(
    onDismissRequest = { if (!syncing) onDismissed() },
    title = { Text(stringResource(R.string.draft_sync_title)) },
    text = {
      Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        val current = synced
        Text(
          if (current == null) stringResource(R.string.draft_sync_built_in)
          else
            stringResource(
              R.string.draft_sync_has_draft,
              shortHash(current.knowledgeBase.hash),
              DateUtils.formatDateTime(
                context,
                current.syncedAt,
                DateUtils.FORMAT_SHOW_DATE or DateUtils.FORMAT_SHOW_TIME,
              ),
            )
        )
        if (syncing) LinearProgressIndicator()
        when (val r = result) {
          null -> {}
          SyncResult.UpToDate -> Text(stringResource(R.string.draft_sync_up_to_date))
          is SyncResult.NewKnowledgeBase -> Text(stringResource(R.string.draft_sync_synced))
          is SyncResult.Failed ->
            Text(
              stringResource(R.string.draft_sync_failed, r.message),
              color = MaterialTheme.colorScheme.error,
            )
        }
      }
    },
    confirmButton = {
      TextButton(
        enabled = !syncing,
        onClick = {
          syncing = true
          result = null
          scope.launch {
            result = repository.sync()
            syncing = false
          }
        },
      ) {
        Text(stringResource(R.string.draft_sync_button))
      }
    },
    dismissButton = {
      TextButton(enabled = !syncing, onClick = onDismissed) {
        Text(stringResource(R.string.draft_sync_close))
      }
    },
  )
}
