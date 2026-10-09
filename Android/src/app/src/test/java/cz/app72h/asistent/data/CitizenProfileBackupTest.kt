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

import cz.app72h.asistent.di.CITIZEN_PROFILE_FILE
import java.io.File
import javax.xml.parsers.DocumentBuilderFactory
import org.junit.Assert.assertEquals
import org.junit.Test
import org.w3c.dom.Element

/** The Citizen Profile stays only on the phone: every kind of Android backup leaves it out. */
class CitizenProfileBackupTest {
  private val path = "datastore/$CITIZEN_PROFILE_FILE"

  /** The `path` of every `<exclude domain="file">` under [parent] tags in the rules file [name]. */
  private fun excludedFiles(name: String, parent: String): List<List<String>> {
    val document =
      DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(File("src/main/res/xml/$name"))
    val parents = document.getElementsByTagName(parent)
    return (0 until parents.length).map { i ->
      val excludes = (parents.item(i) as Element).getElementsByTagName("exclude")
      (0 until excludes.length)
        .map { excludes.item(it) as Element }
        .filter { it.getAttribute("domain") == "file" }
        .map { it.getAttribute("path") }
    }
  }

  @Test
  fun autoBackupBeforeAndroid12LeavesTheProfileOut() {
    assertEquals(listOf(listOf(path)), excludedFiles("backup_rules.xml", "full-backup-content"))
  }

  @Test
  fun cloudBackupAndDeviceTransferLeaveTheProfileOut() {
    for (kind in listOf("cloud-backup", "device-transfer")) {
      assertEquals(kind, listOf(listOf(path)), excludedFiles("data_extraction_rules.xml", kind))
    }
  }
}
