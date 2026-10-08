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

package cz.app72h.asistent.ui.common

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.BatteryManager
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.BatteryAlert
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import cz.app72h.asistent.core.lowBatteryPercent
import cz.app72h.asistent.ui.text.AppText
import cz.app72h.asistent.ui.text.appText

/**
 * A warning while the battery is low and not charging ([lowBatteryPercent]), suggesting how to save
 * it. The Citizen can close it; it stays closed until the app is opened again.
 */
@Composable
fun LowBatteryWarning(modifier: Modifier = Modifier) {
  val percent = rememberLowBatteryPercent() ?: return
  var dismissed by rememberSaveable { mutableStateOf(false) }
  if (dismissed) return
  Surface(
    color = MaterialTheme.colorScheme.tertiaryContainer,
    contentColor = MaterialTheme.colorScheme.onTertiaryContainer,
    shape = MaterialTheme.shapes.medium,
    modifier = modifier,
  ) {
    Row(
      modifier = Modifier.padding(start = 12.dp, top = 4.dp, bottom = 4.dp),
      verticalAlignment = Alignment.CenterVertically,
      horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
      Icon(Icons.Rounded.BatteryAlert, contentDescription = null)
      Text(
        appText(AppText.BATTERY_LOW, "percent" to percent),
        style = MaterialTheme.typography.bodyMedium,
        modifier = Modifier.weight(1f).padding(vertical = 8.dp),
      )
      IconButton(onClick = { dismissed = true }) {
        Icon(Icons.Rounded.Close, contentDescription = appText(AppText.COMMON_CLOSE))
      }
    }
  }
}

/** The battery charge in percent while it is low enough to warn about, otherwise null. */
@Composable
private fun rememberLowBatteryPercent(): Int? {
  val context = LocalContext.current
  var percent by remember { mutableStateOf<Int?>(null) }
  DisposableEffect(context) {
    val receiver =
      object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
          percent = intent.readLowBatteryPercent()
        }
      }
    // The battery broadcast is sticky: registering returns the current state straight away.
    ContextCompat.registerReceiver(
        context,
        receiver,
        IntentFilter(Intent.ACTION_BATTERY_CHANGED),
        ContextCompat.RECEIVER_NOT_EXPORTED,
      )
      ?.let { percent = it.readLowBatteryPercent() }
    onDispose { context.unregisterReceiver(receiver) }
  }
  return percent
}

private fun Intent.readLowBatteryPercent(): Int? =
  lowBatteryPercent(
    level = getIntExtra(BatteryManager.EXTRA_LEVEL, -1),
    scale = getIntExtra(BatteryManager.EXTRA_SCALE, -1),
    charging = getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) != 0,
  )
