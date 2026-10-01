/*
 * Copyright 2025 Google LLC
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

package cz.app72h.asistent.common

import android.content.Context
import android.os.Build
import android.util.Log
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.ime
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.focus.onFocusEvent
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import com.google.gson.Gson
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject

private const val TAG = "AGUtils"

const val LOCAL_URL_BASE = "https://appassets.androidplatform.net"

/**
 * Parser for [convertStringToJsonObject].
 *
 * Lenient because the Gson `JsonParser.parseString` this replaced parsed in lenient mode, and the
 * input is model-written, so unquoted keys and values are common and used to be accepted. The
 * default [Json] rejects them.
 *
 * This is not full parity: kotlinx leniency has no notion of single-quoted strings, so `{'a':'b'}`
 * yields the key `'a'` rather than `a`. There is no [Json] option for that.
 */
private val lenientJson = Json { isLenient = true }

fun cleanUpMediapipeTaskErrorMessage(message: String): String {
  val index = message.indexOf("=== Source Location Trace")
  if (index >= 0) {
    return message.substring(0, index)
  }
  return message
}

fun processLlmResponse(response: String): String {
  return response.replace("\\n", "\n")
}

inline fun <reified T> getJsonResponse(url: String): JsonObjAndTextContent<T>? {
  try {
    val connection = URL(url).openConnection() as HttpURLConnection
    connection.requestMethod = "GET"
    connection.connect()

    val responseCode = connection.responseCode
    if (responseCode == HttpURLConnection.HTTP_OK) {
      val inputStream = connection.inputStream
      val response = inputStream.bufferedReader().use { it.readText() }

      val jsonObj = parseJson<T>(response)
      return if (jsonObj != null) {
        JsonObjAndTextContent(jsonObj = jsonObj, textContent = response)
      } else {
        null
      }
    } else {
      Log.e("AGUtils", "HTTP error: $responseCode")
    }
  } catch (e: Exception) {
    Log.e("AGUtils", "Error when getting or parsing json response", e)
  }

  return null
}

/** Parses a JSON string into an object of type [T] using Gson. */
inline fun <reified T> parseJson(response: String): T? {
  return try {
    val gson = Gson()
    gson.fromJson(response, T::class.java)
  } catch (e: Exception) {
    Log.e("AGUtils", "Error parsing JSON string", e)
    null
  }
}

fun isPixel10(): Boolean {
  return Build.MODEL != null && Build.MODEL.lowercase().contains("pixel 10")
}

fun isPixel11(): Boolean {
  return Build.MODEL != null && Build.MODEL.lowercase().contains("pixel 11")
}

/**
 * Returns the base directory for storing models. On Pixel 11 with "CD1A" builds, internal app
 * storage (filesDir) is used to avoid FUSE filesystem DMA mapping issues.
 */
fun getModelStorageDir(context: Context): File {
  val isCd1aBuild = Build.ID != null && Build.ID.startsWith("CD1A")
  return if (isPixel11() && isCd1aBuild) {
    context.filesDir
  } else {
    context.getExternalFilesDir(null) ?: context.filesDir
  }
}

fun isPixelDevice(): Boolean {
  return Build.MODEL != null && Build.MODEL.lowercase().contains("pixel")
}

fun Modifier.clearFocusOnKeyboardDismiss(): Modifier = composed {
  var isFocused by remember { mutableStateOf(false) }
  var keyboardAppearedSinceLastFocused by remember { mutableStateOf(false) }

  if (isFocused) {
    val imeIsVisible = WindowInsets.ime.getBottom(LocalDensity.current) > 0
    val focusManager = LocalFocusManager.current

    LaunchedEffect(imeIsVisible) {
      if (imeIsVisible) {
        keyboardAppearedSinceLastFocused = true
      } else if (keyboardAppearedSinceLastFocused) {
        focusManager.clearFocus()
      }
    }
  }

  onFocusEvent {
    if (isFocused != it.isFocused) {
      isFocused = it.isFocused
      if (isFocused) keyboardAppearedSinceLastFocused = false
    }
  }
}

fun convertStringToJsonObject(jsonString: String): JsonObject {
  return try {
    lenientJson.parseToJsonElement(jsonString).jsonObject
  } catch (e: Exception) {
    Log.w(TAG, "Could not parse JSON string; using an empty object", e)
    JsonObject(emptyMap())
  }
}
