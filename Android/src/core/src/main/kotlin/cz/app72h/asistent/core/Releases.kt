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

import java.io.File
import java.io.IOException
import java.security.MessageDigest

/** What the `prod` app offers the Citizen about the latest Release. */
sealed interface ReleaseOffer {
  /** The phone has the latest Release, or the app cannot tell now (offline). */
  data object None : ReleaseOffer

  /** A newer Release the Citizen has not been asked about: ask whether to download it now. */
  data class Ask(val hash: String) : ReleaseOffer

  /** A newer Release the Citizen postponed: a quiet badge, never another question. */
  data class Badge(val hash: String) : ReleaseOffer
}

/** Remembers on the phone which Release (by hash) the Citizen postponed. */
interface PostponedRelease {
  fun read(): String?

  fun write(hash: String)
}

/** Decides what the `prod` app offers about the latest Release: asked once, then only a badge. */
class ReleaseUpdates(private val postponed: PostponedRelease) {
  /**
   * Compares the phone's [current] Knowledge Base with the latest Release at [source], reading only
   * its hash. Any failure (offline, no Release cut yet) offers nothing. Blocks on the network.
   */
  fun check(current: KnowledgeBase, source: KnowledgeBaseSource): ReleaseOffer {
    val hash =
      try {
        source.hash()
      } catch (e: Exception) {
        return ReleaseOffer.None
      }
    return when (hash) {
      current.hash -> ReleaseOffer.None
      postponed.read() -> ReleaseOffer.Badge(hash)
      else -> ReleaseOffer.Ask(hash)
    }
  }

  /** The Citizen chose "later": from now on this Release shows only a badge. */
  fun postpone(offer: ReleaseOffer.Ask): ReleaseOffer.Badge {
    postponed.write(offer.hash)
    return ReleaseOffer.Badge(offer.hash)
  }
}

/**
 * Whether the app answers from the [synced] Knowledge Base rather than the [bundled] one: always,
 * unless an app update brought a newer Release than the one synced before. (A Draft, which only
 * the `dev` app syncs, has no number and always wins.)
 */
fun prefersSynced(bundled: KnowledgeBase, synced: KnowledgeBase): Boolean {
  val bundledNumber = bundled.releaseNumber ?: return true
  val syncedNumber = synced.releaseNumber ?: return true
  return syncedNumber >= bundledNumber
}

/** The latest Release cannot go into the APK. */
class InvalidReleaseException(message: String) : Exception(message)

/**
 * Writes the latest Release at [source] into [outDir] as the APK bundles it: `snapshot.json` and
 * `images/<image id>`. Returns that Release, or null when none has been cut yet ([outDir] is then
 * left empty, so the app falls back to its sample Knowledge Base). Throws [InvalidReleaseException]
 * when the Release fails validation or an image does not match its hash, and [IOException] when
 * the source cannot be reached: the build must fail rather than ship something unchecked.
 */
fun bundleRelease(source: KnowledgeBaseSource, outDir: File): KnowledgeBase? {
  outDir.deleteRecursively()
  outDir.mkdirs()
  try {
    source.hash()
  } catch (e: NotFoundException) {
    return null
  }
  val json = source.snapshot()
  val release =
    when (val result = loadSnapshot(json, Flavour.PROD)) {
      is SnapshotResult.Loaded -> result.knowledgeBase
      is SnapshotResult.Rejected ->
        throw InvalidReleaseException(
          "The latest Release is not valid: ${result.errors.joinToString("; ")}"
        )
    }
  val imagesDir = File(outDir, "images").apply { mkdirs() }
  for (image in release.images) {
    val bytes = source.image(image.url)
    if (sha256(bytes) != image.sha256) {
      throw InvalidReleaseException(
        "Image \"${image.id}\" of the latest Release does not match its sha256 (${image.url})"
      )
    }
    File(imagesDir, image.id).writeBytes(bytes)
  }
  File(outDir, "snapshot.json").writeText(json)
  return release
}

/**
 * Bundles the latest Release for the APK build:
 * `<snapshot document URL> <output folder> [--may-be-offline]`. With `--may-be-offline` an
 * unreachable Studio bundles nothing instead of failing. The build runs it, so it reports problems
 * in its exit code and output.
 */
fun main(args: Array<String>) {
  require(args.size in 2..3) { "Usage: <snapshot document URL> <output folder> [--may-be-offline]" }
  val out = File(args[1])
  val release =
    try {
      bundleRelease(FirestoreKnowledgeBaseSource(args[0], UrlHttp), out)
    } catch (e: InvalidReleaseException) {
      System.err.println(e.message)
      kotlin.system.exitProcess(1)
    } catch (e: IOException) {
      val problem = "Could not fetch the latest Release from ${args[0]}: ${e.message}."
      if (args.getOrNull(2) != "--may-be-offline") {
        System.err.println(
          "$problem Check the internet connection, or build with -Pstudio.bundleRelease=false " +
            "to bundle only the sample."
        )
        kotlin.system.exitProcess(1)
      }
      out.deleteRecursively()
      println("$problem This debug build bundles only the sample Knowledge Base.")
      return
    }
  println(
    if (release == null) "No Release has been cut yet: the APK bundles the sample Knowledge Base."
    else "The APK bundles Release ${release.releaseNumber} (${shortHash(release.hash)})."
  )
}

internal fun sha256(bytes: ByteArray): String =
  MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }
