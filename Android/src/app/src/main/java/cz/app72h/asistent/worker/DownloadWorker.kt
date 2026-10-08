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

package cz.app72h.asistent.worker

import android.annotation.SuppressLint
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.work.CoroutineWorker
import androidx.work.Data
import androidx.work.ForegroundInfo
import androidx.work.WorkerParameters
import cz.app72h.asistent.MainActivity
import cz.app72h.asistent.common.getModelStorageDir
import cz.app72h.asistent.data.KEY_MODEL_COMMIT_HASH
import cz.app72h.asistent.data.KEY_MODEL_DOWNLOAD_ERROR_MESSAGE
import cz.app72h.asistent.data.KEY_MODEL_DOWNLOAD_FILE_NAME
import cz.app72h.asistent.data.KEY_MODEL_DOWNLOAD_MODEL_DIR
import cz.app72h.asistent.data.KEY_MODEL_DOWNLOAD_RATE
import cz.app72h.asistent.data.KEY_MODEL_DOWNLOAD_RECEIVED_BYTES
import cz.app72h.asistent.data.KEY_MODEL_DOWNLOAD_REMAINING_MS
import cz.app72h.asistent.data.KEY_MODEL_EXTRA_DATA_DOWNLOAD_FILE_NAMES
import cz.app72h.asistent.data.KEY_MODEL_EXTRA_DATA_ONLY
import cz.app72h.asistent.data.KEY_MODEL_EXTRA_DATA_URLS
import cz.app72h.asistent.data.KEY_MODEL_IS_ZIP
import cz.app72h.asistent.data.KEY_MODEL_NAME
import cz.app72h.asistent.data.KEY_MODEL_START_UNZIPPING
import cz.app72h.asistent.data.KEY_MODEL_TOTAL_BYTES
import cz.app72h.asistent.data.KEY_MODEL_UNZIPPED_DIR
import cz.app72h.asistent.data.KEY_MODEL_URL
import cz.app72h.asistent.data.TMP_FILE_EXT
import java.io.BufferedInputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.zip.ZipEntry
import java.util.zip.ZipInputStream
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext

private const val TAG = "AGDownloadWorker"

/** How many times a download is tried before it fails; each retry resumes the partial file. */
private const val MAX_DOWNLOAD_ATTEMPTS = 5

data class UrlAndFileName(val url: String, val fileName: String)

/** The server answered a download with an error status. */
private class HttpStatusException(code: Int) : IOException("HTTP error code: $code")

private const val HTTP_RANGE_NOT_SATISFIABLE = 416

private const val FOREGROUND_NOTIFICATION_CHANNEL_ID = "model_download_channel_foreground"
private var channelCreated = false

class DownloadWorker(context: Context, params: WorkerParameters) :
  CoroutineWorker(context, params) {
  private val modelsDir = getModelStorageDir(context)

  private val notificationManager =
    context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

  // Unique notification id.
  private val notificationId: Int = params.id.hashCode()

  init {
    if (!channelCreated) {
      // Create a notification channel for showing notifications for model downloading progress.
      val channel =
        NotificationChannel(
            FOREGROUND_NOTIFICATION_CHANNEL_ID,
            "Model Downloading",
            // Make it silent.
            NotificationManager.IMPORTANCE_LOW,
          )
          .apply { description = "Notifications for model downloading" }
      notificationManager.createNotificationChannel(channel)
      channelCreated = true
    }
  }

  override suspend fun doWork(): Result {
    val isExtraDataOnly = inputData.getBoolean(KEY_MODEL_EXTRA_DATA_ONLY, false)
    val fileUrl = inputData.getString(KEY_MODEL_URL)
    val modelName = inputData.getString(KEY_MODEL_NAME) ?: "Model"
    val version = inputData.getString(KEY_MODEL_COMMIT_HASH)!!
    val fileName = inputData.getString(KEY_MODEL_DOWNLOAD_FILE_NAME)
    val modelDir = inputData.getString(KEY_MODEL_DOWNLOAD_MODEL_DIR)!!
    val isZip = inputData.getBoolean(KEY_MODEL_IS_ZIP, false)
    val unzippedDir = inputData.getString(KEY_MODEL_UNZIPPED_DIR)
    val extraDataFileUrls = inputData.getString(KEY_MODEL_EXTRA_DATA_URLS)?.split(",") ?: listOf()
    val extraDataFileNames =
      inputData.getString(KEY_MODEL_EXTRA_DATA_DOWNLOAD_FILE_NAMES)?.split(",") ?: listOf()
    val totalBytes = inputData.getLong(KEY_MODEL_TOTAL_BYTES, 0L)

    return withContext(Dispatchers.IO) {
      if (!isExtraDataOnly && (fileUrl == null || fileName == null)) {
        Result.failure()
      } else {
        return@withContext try {
          // Set the worker as a foreground service immediately.
          setForeground(createForegroundInfo(progress = 0, modelName = modelName))

          // Collect data for all files.
          val allFiles: MutableList<UrlAndFileName> = mutableListOf()
          if (!isExtraDataOnly && fileUrl != null && fileName != null) {
            allFiles.add(UrlAndFileName(url = fileUrl, fileName = fileName))
          }
          for (index in extraDataFileUrls.indices) {
            allFiles.add(
              UrlAndFileName(url = extraDataFileUrls[index], fileName = extraDataFileNames[index])
            )
          }
          Log.d(TAG, "About to download: $allFiles")

          // Download them in sequence.
          // TODO: maybe consider downloading them in parallel.
          var downloadedBytes = 0L
          val bytesReadSizeBuffer: MutableList<Long> = mutableListOf()
          val bytesReadLatencyBuffer: MutableList<Long> = mutableListOf()
          for (file in allFiles) {
            // Prepare output file's dir.
            val outputDir =
              File(modelsDir, listOf(modelDir, version).joinToString(separator = File.separator))
            if (!outputDir.exists()) {
              outputDir.mkdirs()
            }

            // A file finished by an earlier attempt of this download is not fetched again.
            val finishedFile = File(outputDir, file.fileName)
            if (
              finishedFile.exists() &&
                !File(outputDir, "${file.fileName}.$TMP_FILE_EXT").exists()
            ) {
              Log.d(TAG, "File '${file.fileName}' already downloaded")
              downloadedBytes += finishedFile.length()
              continue
            }

            val url = URL(file.url)

            val connection = url.openConnection() as HttpURLConnection

            // Read the tmp file and see if it is partially downloaded.
            val outputTmpFile =
              File(
                modelsDir,
                listOf(modelDir, version, "${file.fileName}.$TMP_FILE_EXT")
                  .joinToString(separator = File.separator),
              )
            val outputFileBytes = outputTmpFile.length()
            if (outputFileBytes > 0) {
              Log.d(
                TAG,
                "File '${outputTmpFile.name}' partial size: ${outputFileBytes}. Trying to resume download",
              )
              connection.setRequestProperty("Range", "bytes=${outputFileBytes}-")
              // Force the server to send non-compressed data to make download resuming work.
              connection.setRequestProperty("Accept-Encoding", "identity")
            }
            connection.connect()
            Log.d(TAG, "response code: ${connection.responseCode}")

            val resumed = connection.responseCode == HttpURLConnection.HTTP_PARTIAL
            if (
              outputFileBytes > 0 &&
                connection.responseCode == HTTP_RANGE_NOT_SATISFIABLE
            ) {
              // The partial file is already complete; only its renaming was interrupted.
              connection.disconnect()
              downloadedBytes += outputFileBytes
              outputTmpFile.renameTo(finishedFile)
              continue
            }
            if (connection.responseCode == HttpURLConnection.HTTP_OK || resumed) {
              val contentRange = connection.getHeaderField("Content-Range")

              if (contentRange != null) {
                // Parse the Content-Range header
                val rangeParts = contentRange.substringAfter("bytes ").split("/")
                val byteRange = rangeParts[0].split("-")
                val startByte = byteRange[0].toLong()
                val endByte = byteRange[1].toLong()

                Log.d(
                  TAG,
                  "Content-Range: $contentRange. Start bytes: ${startByte}, end bytes: $endByte",
                )

                downloadedBytes += startByte
              } else {
                Log.d(TAG, "Download starts from beginning.")
              }
            } else {
              throw HttpStatusException(connection.responseCode)
            }

            val inputStream = connection.inputStream
            // Without a resumed range the server sends the whole file: start the file again.
            val outputStream = FileOutputStream(outputTmpFile, resumed /* append */)

            val buffer = ByteArray(DEFAULT_BUFFER_SIZE)
            var bytesRead: Int
            var lastSetProgressTs: Long = 0
            var deltaBytes = 0L
            while (inputStream.read(buffer).also { bytesRead = it } != -1) {
              coroutineContext.ensureActive()
              outputStream.write(buffer, 0, bytesRead)
              downloadedBytes += bytesRead
              deltaBytes += bytesRead

              // Report progress every 200 ms.
              val curTs = System.currentTimeMillis()
              if (curTs - lastSetProgressTs > 200) {
                // Calculate download rate.
                var bytesPerMs = 0f
                if (lastSetProgressTs != 0L) {
                  if (bytesReadSizeBuffer.size == 5) {
                    bytesReadSizeBuffer.removeAt(0)
                  }
                  bytesReadSizeBuffer.add(deltaBytes)
                  if (bytesReadLatencyBuffer.size == 5) {
                    bytesReadLatencyBuffer.removeAt(0)
                  }
                  bytesReadLatencyBuffer.add(curTs - lastSetProgressTs)
                  deltaBytes = 0L
                  bytesPerMs = bytesReadSizeBuffer.sum().toFloat() / bytesReadLatencyBuffer.sum()
                }

                // Calculate remaining seconds
                var remainingMs = 0f
                if (bytesPerMs > 0f && totalBytes > 0L) {
                  remainingMs = (totalBytes - downloadedBytes) / bytesPerMs
                }

                setProgress(
                  Data.Builder()
                    .putLong(KEY_MODEL_DOWNLOAD_RECEIVED_BYTES, downloadedBytes)
                    .putLong(KEY_MODEL_DOWNLOAD_RATE, (bytesPerMs * 1000).toLong())
                    .putLong(KEY_MODEL_DOWNLOAD_REMAINING_MS, remainingMs.toLong())
                    .build()
                )
                setForeground(
                  createForegroundInfo(
                    progress =
                      if (totalBytes > 0L) (downloadedBytes * 100 / totalBytes).toInt() else 0,
                    modelName = modelName,
                  )
                )
                Log.d(TAG, "downloadedBytes: $downloadedBytes")
                lastSetProgressTs = curTs
              }
            }

            outputStream.close()
            inputStream.close()

            // Rename the tmp file to the original file name by removing the tmp file ext.
            val originalFilePath = outputTmpFile.absolutePath.replace(".$TMP_FILE_EXT", "")
            val originalFile = File(originalFilePath)
            if (originalFile.exists()) {
              originalFile.delete()
            }
            outputTmpFile.renameTo(originalFile)
            Log.d(TAG, "Download done")

            // Unzip if the downloaded file is a zip.
            val shouldUnzip =
              (file.fileName == fileName && isZip) ||
                file.fileName.endsWith(".zip", ignoreCase = true)
            if (shouldUnzip && originalFile.exists()) {
              setProgress(Data.Builder().putBoolean(KEY_MODEL_START_UNZIPPING, true).build())

              // Prepare target dir.
              val destDir =
                if (file.fileName == fileName && !unzippedDir.isNullOrEmpty()) {
                  File(outputDir, unzippedDir)
                } else if (file.fileName != fileName) {
                  val folderName = file.fileName.substringBeforeLast(".")
                  var hasPrefix = false
                  try {
                    ZipInputStream(BufferedInputStream(FileInputStream(originalFile))).use {
                      checkZipIn ->
                      var checkEntry = checkZipIn.nextEntry
                      while (checkEntry != null) {
                        if (checkEntry.name.startsWith("$folderName/")) {
                          hasPrefix = true
                          break
                        }
                        checkEntry = checkZipIn.nextEntry
                      }
                    }
                  } catch (e: Exception) {
                    Log.w(TAG, "Failed to inspect zip entries for prefix: ${e.message}")
                  }
                  if (hasPrefix) outputDir else File(outputDir, folderName)
                } else {
                  outputDir
                }
              if (!destDir.exists()) {
                destDir.mkdirs()
              }

              // Unzip.
              val unzipBuffer = ByteArray(8192)
              ZipInputStream(BufferedInputStream(FileInputStream(originalFile))).use { zipIn ->
                var zipEntry: ZipEntry? = zipIn.nextEntry
                while (zipEntry != null) {
                  coroutineContext.ensureActive()
                  val outFile = File(destDir, zipEntry.name)
                  // Guard against Zip Slip.
                  if (
                    outFile.canonicalPath.startsWith(destDir.canonicalPath + File.separator) ||
                      outFile.canonicalPath == destDir.canonicalPath
                  ) {
                    // Extract files.
                    if (!zipEntry.isDirectory) {
                      outFile.parentFile?.mkdirs()
                      FileOutputStream(outFile).use { fos ->
                        var len: Int
                        while (zipIn.read(unzipBuffer).also { len = it } > 0) {
                          coroutineContext.ensureActive()
                          fos.write(unzipBuffer, 0, len)
                        }
                      }
                    } else {
                      outFile.mkdirs()
                    }
                  } else {
                    throw SecurityException(
                      "Zip entry is outside of the target dir: ${zipEntry.name}"
                    )
                  }

                  zipIn.closeEntry()
                  zipEntry = zipIn.nextEntry
                }
              }

              // Delete the original zip file.
              originalFile.delete()
            }
          }
          Result.success()
        } catch (e: IOException) {
          Log.e(TAG, e.message, e)
          // A dropped connection: WorkManager runs the download again once the phone is online,
          // and it resumes from the partly downloaded file.
          // An HTTP error (e.g. a moved file) does not go away by retrying.
          if (e !is HttpStatusException && runAttemptCount < MAX_DOWNLOAD_ATTEMPTS - 1) {
            return@withContext Result.retry()
          }
          Result.failure(
            Data.Builder().putString(KEY_MODEL_DOWNLOAD_ERROR_MESSAGE, e.message).build()
          )
        }
      }
    }
  }

  override suspend fun getForegroundInfo(): ForegroundInfo {
    // Initial progress is 0
    return createForegroundInfo(0)
  }

  /**
   * Creates a [ForegroundInfo] object for the download worker's ongoing notification. This
   * notification is used to keep the worker running in the foreground, indicating to the user that
   * an active download is in progress.
   */
  @SuppressLint("PendingIntentMutability")
  private fun createForegroundInfo(progress: Int, modelName: String? = null): ForegroundInfo {
    // Create a notification for the foreground service
    var title = "Downloading model"
    if (modelName != null) {
      title = "Downloading \"$modelName\""
    }
    val content = "Downloading in progress: $progress%"

    val intent =
      Intent(applicationContext, MainActivity::class.java).apply {
        flags = Intent.FLAG_ACTIVITY_SINGLE_TOP
      }
    val pendingIntent =
      PendingIntent.getActivity(
        applicationContext,
        0,
        intent,
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
      )

    val notification =
      NotificationCompat.Builder(applicationContext, FOREGROUND_NOTIFICATION_CHANNEL_ID)
        .setContentTitle(title)
        .setContentText(content)
        .setSmallIcon(android.R.drawable.ic_dialog_info)
        .setOngoing(true) // Makes the notification non-dismissable
        .setProgress(100, progress, false) // Show progress
        .setContentIntent(pendingIntent)
        .build()

    return ForegroundInfo(
      notificationId,
      notification,
      ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC,
    )
  }
}
