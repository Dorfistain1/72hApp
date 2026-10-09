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

package cz.app72h.asistent.di

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.core.DataStoreFactory
import androidx.datastore.core.Serializer
import androidx.datastore.dataStoreFile
import cz.app72h.asistent.AppLifecycleProvider
import cz.app72h.asistent.CitizenProfileSerializer
import cz.app72h.asistent.GalleryLifecycleProvider
import cz.app72h.asistent.SettingsSerializer
import cz.app72h.asistent.SkillsSerializer
import cz.app72h.asistent.UserDataSerializer
import cz.app72h.asistent.appFlavour
import cz.app72h.asistent.core.DeveloperOptions
import cz.app72h.asistent.data.ChatSessionRepository
import cz.app72h.asistent.data.DataStoreDeveloperChoiceStore
import cz.app72h.asistent.data.DataStoreRepository
import cz.app72h.asistent.data.DefaultChatSessionRepository
import cz.app72h.asistent.data.DefaultDataStoreRepository
import cz.app72h.asistent.data.DefaultDownloadRepository
import cz.app72h.asistent.data.DownloadRepository
import cz.app72h.asistent.data.KnowledgeBaseRepository
import cz.app72h.asistent.proto.CitizenProfileData
import cz.app72h.asistent.proto.Settings
import cz.app72h.asistent.proto.Skills
import cz.app72h.asistent.proto.UserData
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.android.qualifiers.ApplicationContext
import dagger.hilt.components.SingletonComponent
import javax.inject.Singleton

@Module
@InstallIn(SingletonComponent::class)
internal object AppModule {

  // Provides the SettingsSerializer
  @Provides
  @Singleton
  fun provideSettingsSerializer(): Serializer<Settings> {
    return SettingsSerializer
  }

  // Provides the UserDataSerializer
  @Provides
  @Singleton
  fun provideUserDataSerializer(): Serializer<UserData> {
    return UserDataSerializer
  }

  // Provides the SkillsSerializer
  @Provides
  @Singleton
  fun provideSkillsSerializer(): Serializer<Skills> {
    return SkillsSerializer
  }

  // Provides DataStore<Settings>
  @Provides
  @Singleton
  fun provideSettingsDataStore(
    @ApplicationContext context: Context,
    settingsSerializer: Serializer<Settings>,
  ): DataStore<Settings> {
    return DataStoreFactory.create(
      serializer = settingsSerializer,
      produceFile = { context.dataStoreFile("settings.pb") },
    )
  }

  // Provides DataStore<UserData>
  @Provides
  @Singleton
  fun provideUserDataDataStore(
    @ApplicationContext context: Context,
    userDataSerializer: Serializer<UserData>,
  ): DataStore<UserData> {
    return DataStoreFactory.create(
      serializer = userDataSerializer,
      produceFile = { context.dataStoreFile("user_data.pb") },
    )
  }

  // Provides DataStore<Skills>
  @Provides
  @Singleton
  fun provideSkillsDataStore(
    @ApplicationContext context: Context,
    skillsSerializer: Serializer<Skills>,
  ): DataStore<Skills> {
    return DataStoreFactory.create(
      serializer = skillsSerializer,
      produceFile = { context.dataStoreFile("skills.pb") },
    )
  }

  // The Citizen Profile, in its own file so that backup_rules.xml and data_extraction_rules.xml
  // can keep it off Android backup.
  @Provides
  @Singleton
  fun provideCitizenProfileDataStore(
    @ApplicationContext context: Context
  ): DataStore<CitizenProfileData> {
    return DataStoreFactory.create(
      serializer = CitizenProfileSerializer,
      produceFile = { context.dataStoreFile(CITIZEN_PROFILE_FILE) },
    )
  }

  // The developer screen's choices; they only ever apply in the dev build.
  @Provides
  @Singleton
  fun provideDeveloperOptions(dataStore: DataStore<Settings>): DeveloperOptions {
    return DeveloperOptions(appFlavour, DataStoreDeveloperChoiceStore(dataStore))
  }

  // Provides AppLifecycleProvider
  @Provides
  @Singleton
  fun provideAppLifecycleProvider(): AppLifecycleProvider {
    return GalleryLifecycleProvider()
  }

  // Provides DataStoreRepository
  @Provides
  @Singleton
  fun provideDataStoreRepository(
    dataStore: DataStore<Settings>,
    userDataDataStore: DataStore<UserData>,
    skillsDataStore: DataStore<Skills>,
    citizenProfileDataStore: DataStore<CitizenProfileData>,
  ): DataStoreRepository {
    return DefaultDataStoreRepository(
      dataStore,
      userDataDataStore,
      skillsDataStore,
      citizenProfileDataStore,
    )
  }

  // Provides ChatSessionRepository
  @Provides
  @Singleton
  fun provideChatSessionRepository(userDataDataStore: DataStore<UserData>): ChatSessionRepository {
    return DefaultChatSessionRepository(userDataDataStore)
  }

  // Provides DownloadRepository
  @Provides
  @Singleton
  fun provideDownloadRepository(
    @ApplicationContext context: Context,
    lifecycleProvider: AppLifecycleProvider,
    knowledgeBaseRepository: KnowledgeBaseRepository,
  ): DownloadRepository {
    return DefaultDownloadRepository(context, lifecycleProvider, knowledgeBaseRepository)
  }
}

/** The Citizen Profile's DataStore file, under files/datastore/; never backed up. */
const val CITIZEN_PROFILE_FILE = "citizen_profile.pb"
