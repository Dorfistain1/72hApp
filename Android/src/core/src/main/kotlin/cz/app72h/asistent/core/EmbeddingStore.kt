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

import java.io.DataInputStream
import java.io.DataOutputStream
import java.io.File
import java.io.IOException

/**
 * Where card embeddings are kept between app launches, so only new or changed cards are embedded
 * after a Sync or an app update. Keys are opaque; [CardSearch.prepare] makes them.
 */
interface EmbeddingStore {
  /** Everything stored; empty when nothing is, or what is stored cannot be read. */
  fun load(): Map<String, FloatArray>

  /** Replaces everything stored with [vectors]. */
  fun save(vectors: Map<String, FloatArray>)
}

class InMemoryEmbeddingStore : EmbeddingStore {
  private var vectors: Map<String, FloatArray> = emptyMap()

  override fun load() = vectors

  override fun save(vectors: Map<String, FloatArray>) {
    this.vectors = vectors.toMap()
  }
}

/** Keeps the embeddings in one binary [file]; it is written whole, through a temporary file. */
class FileEmbeddingStore(private val file: File) : EmbeddingStore {
  override fun load(): Map<String, FloatArray> {
    if (!file.exists()) return emptyMap()
    return try {
      DataInputStream(file.inputStream().buffered()).use { input ->
        if (input.readInt() != FORMAT_VERSION) return emptyMap()
        val count = input.readInt()
        if (count < 0) return emptyMap()
        buildMap {
          repeat(count) {
            val key = input.readUTF()
            val size = input.readInt()
            if (size !in 0..MAX_VECTOR_SIZE) return emptyMap()
            put(key, FloatArray(size) { input.readFloat() })
          }
        }
      }
    } catch (e: IOException) {
      // A damaged file only costs embedding the cards again.
      emptyMap()
    }
  }

  override fun save(vectors: Map<String, FloatArray>) {
    file.parentFile?.mkdirs()
    val temporary = File(file.path + ".tmp")
    DataOutputStream(temporary.outputStream().buffered()).use { output ->
      output.writeInt(FORMAT_VERSION)
      output.writeInt(vectors.size)
      for ((key, vector) in vectors) {
        output.writeUTF(key)
        output.writeInt(vector.size)
        vector.forEach(output::writeFloat)
      }
    }
    if (!temporary.renameTo(file)) {
      file.delete()
      temporary.renameTo(file)
    }
  }

  private companion object {
    const val FORMAT_VERSION = 1
    /** Far above any embedding model's vector size; a larger size means a damaged file. */
    const val MAX_VECTOR_SIZE = 65536
  }
}
