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

package cz.app72h.asistent.core

/**
 * The on-device embedding model, as card search sees it (ADR-0004). The real implementation
 * (LiteRT-LM's `EmbeddingEngine`) lives in the Android layer; tests use a fake.
 */
interface TextEmbedder {
  /**
   * Identifies the model file. Stored embeddings are only reused by an embedder with the same id,
   * since vectors fit only the exact model that made them.
   */
  val modelId: String

  /** Turns [text] into a vector of length 1, so cosine similarity is the dot product. */
  suspend fun embed(text: String): FloatArray
}
