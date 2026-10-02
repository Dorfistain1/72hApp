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

package cz.app72h.asistent.runtime

import com.google.ai.edge.litertlm.Backend
import com.google.ai.edge.litertlm.EmbeddingEngine
import com.google.ai.edge.litertlm.EmbeddingEngineConfig
import com.google.ai.edge.litertlm.InputData
import cz.app72h.asistent.core.TextEmbedder
import java.io.File
import kotlin.math.sqrt
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/**
 * [TextEmbedder] on LiteRT-LM's [EmbeddingEngine], on the CPU (ADR-0004). Granite Embedding's
 * vectors are already of length 1 (#20); they are normalized anyway, in case another model's are
 * not.
 */
class LiteRtTextEmbedder private constructor(private val engine: EmbeddingEngine, file: File) :
  TextEmbedder, AutoCloseable {
  // The file name and size: a different model file never shares either with this one.
  override val modelId: String = "${file.name}:${file.length()}"

  private val lock = Mutex()

  override suspend fun embed(text: String): FloatArray =
    lock.withLock {
      withContext(Dispatchers.Default) {
        normalized(engine.computeEmbedding(listOf(InputData.Text(text))).embedding)
      }
    }

  override fun close() = engine.close()

  companion object {
    /** Loads the embedding model in [file]; takes a few seconds. */
    fun load(file: File): LiteRtTextEmbedder {
      val engine =
        EmbeddingEngine(EmbeddingEngineConfig(modelPath = file.path, backend = Backend.CPU()))
      try {
        engine.initialize()
      } catch (e: Exception) {
        engine.close()
        throw e
      }
      return LiteRtTextEmbedder(engine, file)
    }
  }
}

private fun normalized(vector: FloatArray): FloatArray {
  val norm = sqrt(vector.sumOf { it.toDouble() * it }).toFloat()
  return if (norm == 0f) vector else FloatArray(vector.size) { vector[it] / norm }
}
