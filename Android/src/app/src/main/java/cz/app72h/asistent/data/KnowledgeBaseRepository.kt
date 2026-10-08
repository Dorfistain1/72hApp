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
import cz.app72h.asistent.core.AppTexts
import cz.app72h.asistent.core.KnowledgeBase
import cz.app72h.asistent.core.Language
import cz.app72h.asistent.core.SnapshotResult
import cz.app72h.asistent.core.citizenLanguage
import cz.app72h.asistent.core.loadSnapshot
import dagger.hilt.android.qualifiers.ApplicationContext
import java.util.Locale
import javax.inject.Inject
import javax.inject.Singleton
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * The Knowledge Base the app answers from and the app's wording (App Texts) in the Citizen's
 * language. Until Sync exists, always the one in the APK.
 */
@Singleton
class KnowledgeBaseRepository
@Inject
constructor(
  @ApplicationContext private val context: Context,
  private val dataStoreRepository: DataStoreRepository,
) {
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

  @Volatile private var pickedLanguage = dataStoreRepository.readAppLanguage()

  private val _appTexts = MutableStateFlow(appTexts())

  /** The app's wording; changes when the Citizen picks another language. */
  val appTexts: StateFlow<AppTexts> = _appTexts.asStateFlow()

  /** The language picked in the app, else the phone's. */
  fun citizenLanguage(): Language = appTexts.value.citizenLanguage

  /** Follows a change of the phone's language, which matters while none is picked. */
  fun refreshPhoneLanguage() {
    _appTexts.value = appTexts()
  }

  /** Shows the app in [language] from now on. */
  fun pickLanguage(language: Language) {
    dataStoreRepository.saveAppLanguage(language)
    pickedLanguage = language
    _appTexts.value = appTexts()
  }

  // The active and the built-in Knowledge Base are the same until Sync exists.
  private fun appTexts() =
    AppTexts(
      knowledgeBase,
      knowledgeBase,
      citizenLanguage(pickedLanguage, Locale.getDefault().language, knowledgeBase),
    )
}
