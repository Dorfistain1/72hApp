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

package cz.app72h.asistent.ui.emergency

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Call
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import cz.app72h.asistent.core.EMERGENCY_NUMBERS
import cz.app72h.asistent.ui.text.AppText
import cz.app72h.asistent.ui.text.appText

/** Full-width button that opens the emergency numbers; for screens without an app bar. */
@Composable
fun EmergencyNumbersButton(modifier: Modifier = Modifier) {
  var show by rememberSaveable { mutableStateOf(false) }
  Button(
    onClick = { show = true },
    colors =
      ButtonDefaults.buttonColors(
        containerColor = MaterialTheme.colorScheme.error,
        contentColor = MaterialTheme.colorScheme.onError,
      ),
    modifier = modifier,
  ) {
    Icon(Icons.Rounded.Call, contentDescription = null, modifier = Modifier.size(20.dp))
    Text(
      appText(AppText.EMERGENCY_TITLE),
      modifier = Modifier.padding(start = 8.dp),
    )
  }
  if (show) EmergencyNumbersScreen(onDismiss = { show = false })
}

/** App bar button that opens the emergency numbers. */
@Composable
fun EmergencyNumbersIconButton() {
  var show by rememberSaveable { mutableStateOf(false) }
  IconButton(onClick = { show = true }) {
    Icon(
      Icons.Rounded.Call,
      contentDescription = appText(AppText.EMERGENCY_TITLE),
      tint = MaterialTheme.colorScheme.error,
    )
  }
  if (show) EmergencyNumbersScreen(onDismiss = { show = false })
}

/**
 * The emergency numbers ([EMERGENCY_NUMBERS]) on a screen of their own, without the Assistant, so
 * they work even when the model does not. Tapping a number opens it in the phone's dialer.
 */
@Composable
fun EmergencyNumbersScreen(onDismiss: () -> Unit) {
  val context = LocalContext.current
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
        Text(appText(AppText.EMERGENCY_TITLE), style = MaterialTheme.typography.headlineSmall)
        Text(appText(AppText.EMERGENCY_INTRO), style = MaterialTheme.typography.bodyLarge)
        for (emergencyNumber in EMERGENCY_NUMBERS) {
          Card(
            colors =
              CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.errorContainer),
            modifier =
              Modifier.fillMaxWidth().clickable {
                val dial = Intent(Intent.ACTION_DIAL, Uri.parse("tel:${emergencyNumber.number}"))
                try {
                  context.startActivity(dial)
                } catch (e: ActivityNotFoundException) {
                  // No dialer (e.g. a tablet): the number stays on screen to dial by hand.
                }
              },
          ) {
            Row(
              modifier = Modifier.padding(16.dp),
              verticalAlignment = Alignment.CenterVertically,
              horizontalArrangement = Arrangement.spacedBy(16.dp),
            ) {
              Text(
                emergencyNumber.number,
                fontSize = 36.sp,
                fontWeight = FontWeight.Bold,
                color = MaterialTheme.colorScheme.onErrorContainer,
              )
              Text(
                appText(AppText.entries.first { it.key == emergencyNumber.textKey }),
                style = MaterialTheme.typography.titleMedium,
                color = MaterialTheme.colorScheme.onErrorContainer,
                modifier = Modifier.weight(1f),
              )
              Icon(
                Icons.Rounded.Call,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.onErrorContainer,
              )
            }
          }
        }
        TextButton(onClick = onDismiss, modifier = Modifier.align(Alignment.End)) {
          Text(appText(AppText.COMMON_CLOSE))
        }
      }
    }
  }
}
