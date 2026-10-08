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

package cz.app72h.asistent.data

import android.content.Context
import android.graphics.BitmapFactory
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import cz.app72h.asistent.appFlavour
import cz.app72h.asistent.core.KnowledgeBase
import cz.app72h.asistent.core.Language
import cz.app72h.asistent.core.SnapshotResult
import cz.app72h.asistent.core.loadSnapshot
import dagger.hilt.android.qualifiers.ApplicationContext
import java.util.Locale
import javax.inject.Inject
import javax.inject.Singleton

/** The Knowledge Base the app answers from. Until Sync exists, always the one in the APK. */
@Singleton
class KnowledgeBaseRepository
@Inject
constructor(@ApplicationContext private val context: Context) {
  val knowledgeBase: KnowledgeBase by lazy {
    val json = context.assets.open(BUNDLED_SNAPSHOT_ASSET).bufferedReader().use { it.readText() }
    // In prod a Draft is rejected, so a Citizen never answers from one.
    when (val result = loadSnapshot(json, appFlavour)) {
      is SnapshotResult.Loaded -> result.knowledgeBase
      // BundledKnowledgeBaseTest keeps this from happening in a built APK.
      is SnapshotResult.Rejected -> error("Bundled Knowledge Base rejected: ${result.errors}")
    }
  }

  /** Decodes the image with [imageId]; null if it is missing or unreadable. */
  fun loadImage(imageId: String): ImageBitmap? =
    runCatching {
        context.assets.open(bundledImageAsset(imageId)).use {
          BitmapFactory.decodeStream(it)?.asImageBitmap()
        }
      }
      .getOrNull()

  /** Until the app has its own language setting, the Citizen's language is the phone's. */
  fun citizenLanguage(): Language = Locale.getDefault().language
}
