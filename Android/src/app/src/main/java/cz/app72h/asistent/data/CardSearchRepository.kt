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
import android.util.Log
import cz.app72h.asistent.core.CardSearch
import cz.app72h.asistent.core.DeveloperOptions
import cz.app72h.asistent.core.FileEmbeddingStore
import cz.app72h.asistent.core.KnowledgeBase
import cz.app72h.asistent.core.Need
import cz.app72h.asistent.core.NeedMatcher
import cz.app72h.asistent.runtime.LiteRtTextEmbedder
import dagger.hilt.android.qualifiers.ApplicationContext
import java.io.File
import javax.inject.Inject
import javax.inject.Singleton
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

private const val TAG = "AGCardSearchRepository"

/**
 * The embedding model's file, downloaded with every chat model as its extra data file (see
 * `model_allowlist.json`), until the Preparation screen (#10) downloads it on its own.
 */
const val EMBEDDING_MODEL_FILE = "granite-embedding-311m-r2_wi8fc.litertlm"

/** Card embeddings kept between launches, so only new or changed cards are embedded again. */
private const val CARD_EMBEDDINGS_FILE = "card-embeddings.bin"

/**
 * The card search the chat answers with (ADR-0004). It is ready once the embedding model is loaded
 * and every card of the Knowledge Base is embedded; until then [cardSearch] is null and the chat
 * says it is preparing the guides.
 *
 * The embedding model stays loaded for the life of the app, beside the chat model. It also matches
 * the Citizen Profile against the Needs ([matchNeeds]).
 */
@Singleton
class CardSearchRepository
@Inject
constructor(
  @ApplicationContext private val context: Context,
  private val knowledgeBaseRepository: KnowledgeBaseRepository,
  /** A simulated weak phone (dev only) has no embedding model either. */
  private val developerOptions: DeveloperOptions,
) {
  private class Ready(val knowledgeBase: KnowledgeBase, val search: CardSearch)

  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
  private var embedding: Job? = null
  @Volatile private var embedder: LiteRtTextEmbedder? = null
  private val loadingEmbedder = Mutex()
  private var needMatcher: NeedMatcher? = null

  @Volatile private var ready: Ready? = null

  /** The card search over [knowledgeBase]; null while its cards are not embedded yet. */
  fun cardSearch(knowledgeBase: KnowledgeBase): CardSearch? =
    ready?.takeIf { it.knowledgeBase === knowledgeBase }?.search

  /**
   * Loads the embedding model that came with the chat [model] and embeds the cards of the current
   * Knowledge Base, unless that is done or under way. Does nothing while the model file is not
   * downloaded yet.
   */
  @Synchronized
  fun prepare(model: Model) {
    val knowledgeBase = knowledgeBaseRepository.knowledgeBase
    if (cardSearch(knowledgeBase) != null || embedding?.isActive == true) return
    val file = File(model.getPath(context = context, fileName = EMBEDDING_MODEL_FILE))
    if (embedder == null && !file.exists()) {
      Log.w(TAG, "Embedding model not downloaded yet: $file")
      return
    }
    embedding =
      scope.launch {
        try {
          val start = System.currentTimeMillis()
          val embedder = loadEmbedder(file)
          val search =
            CardSearch.prepare(
              knowledgeBase = knowledgeBase,
              embedder = embedder,
              store = FileEmbeddingStore(File(context.filesDir, CARD_EMBEDDINGS_FILE)),
              onProgress = { done, total -> Log.d(TAG, "Embedding cards: $done/$total") },
            )
          ready = Ready(knowledgeBase, search)
          Log.d(TAG, "Card search ready in ${System.currentTimeMillis() - start} ms")
        } catch (e: Exception) {
          // The next question tries again.
          Log.e(TAG, "Preparing card search failed", e)
        }
      }
  }

  /**
   * The card search over the current Knowledge Base, waiting until its cards are embedded; null when
   * the embedding model that came with [model] is not on the phone, or embedding failed.
   */
  suspend fun awaitCardSearch(model: Model): CardSearch? {
    prepare(model)
    synchronized(this) { embedding }?.join()
    return cardSearch(knowledgeBaseRepository.knowledgeBase)
  }

  /**
   * The ids of the [needs] that [profileText] matches (ADR-0005); null when the embedding
   * model that came with [model] is not on the phone, as on a Tips-only phone, so nothing can be
   * matched.
   */
  suspend fun matchNeeds(
    model: Model?,
    needs: List<Need>,
    profileText: String,
  ): Set<String>? =
    withContext(Dispatchers.Default) {
      if (developerOptions.simulatesWeakPhone()) return@withContext null
      val embedder =
        embedder
          ?: model
            ?.let { File(it.getPath(context = context, fileName = EMBEDDING_MODEL_FILE)) }
            ?.takeIf { it.exists() }
            ?.let { loadEmbedder(it) }
          ?: return@withContext null
      // The example profiles stay embedded for the life of the app, like the cards.
      val matcher =
        synchronized(this@CardSearchRepository) {
          needMatcher ?: NeedMatcher(embedder).also { needMatcher = it }
        }
      matcher.match(profileText, needs)
    }

  /** The loaded embedding model, loading it from [file] the first time. */
  private suspend fun loadEmbedder(file: File): LiteRtTextEmbedder =
    loadingEmbedder.withLock { embedder ?: LiteRtTextEmbedder.load(file).also { embedder = it } }
}
