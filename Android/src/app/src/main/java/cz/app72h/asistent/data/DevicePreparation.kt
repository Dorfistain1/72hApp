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

import android.app.ActivityManager
import android.content.Context
import android.os.Build
import android.os.StatFs
import cz.app72h.asistent.common.getModelStorageDir
import cz.app72h.asistent.core.Device
import cz.app72h.asistent.core.PreparationModel
import cz.app72h.asistent.core.ramGigabytes

/**
 * Everything the Download button fetches for this model, the embedding model with it (ADR-0004).
 */
val Model.downloadBytes: Long
  get() = downloadInfo.totalBytes

/** This chat model as Preparation sees it; null if the model list gives it no tier. */
fun Model.preparationModel(): PreparationModel? =
  tier?.let { PreparationModel(name = name, tier = it, downloadBytes = downloadBytes) }

/** The phone's RAM and the free storage where models are downloaded. */
fun readDevice(context: Context): Device {
  val memoryInfo = ActivityManager.MemoryInfo()
  (context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager).getMemoryInfo(memoryInfo)
  val advertised =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) memoryInfo.advertisedMem
    else 0L
  return Device(
    ramGb = ramGigabytes(totalBytes = memoryInfo.totalMem, advertisedBytes = advertised),
    freeStorageBytes = StatFs(getModelStorageDir(context).path).availableBytes,
  )
}
