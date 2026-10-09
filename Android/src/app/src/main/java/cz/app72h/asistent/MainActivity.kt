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

package cz.app72h.asistent

import android.animation.ObjectAnimator
import android.os.Build
import android.os.Bundle
import android.view.View
import android.view.animation.DecelerateInterpolator
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.core.animation.doOnEnd
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.lifecycle.lifecycleScope
import cz.app72h.asistent.data.KnowledgeBaseRepository
import cz.app72h.asistent.ui.knowledgecard.LocalKnowledgeBaseRepository
import cz.app72h.asistent.ui.modelmanager.ModelManagerViewModel
import cz.app72h.asistent.ui.sync.ReleaseUpdateOnLaunch
import cz.app72h.asistent.ui.text.LocalAppTexts
import cz.app72h.asistent.ui.theme.GalleryTheme
import dagger.hilt.android.AndroidEntryPoint
import javax.inject.Inject
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

@AndroidEntryPoint
class MainActivity : ComponentActivity() {

  private val modelManagerViewModel: ModelManagerViewModel by viewModels()
  // Lazy, so the Knowledge Base is first read when the UI is shown, not during onCreate.
  @Inject lateinit var knowledgeBaseRepository: dagger.Lazy<KnowledgeBaseRepository>
  private var splashScreenAboutToExit: Boolean = false
  private var contentSet: Boolean = false

  override fun onCreate(savedInstanceState: Bundle?) {
    // We intentionally pass null to discard the saved instance state bundle.
    // This prevents Jetpack Compose from automatically restoring the previous screen
    // and forces the app to start cleanly in the chat after an OS kill.
    super.onCreate(null)

    fun setContent() {
      if (contentSet) {
        return
      }

      // A changed phone language recreates the activity, so this follows it.
      val repository = knowledgeBaseRepository.get().apply { refreshPhoneLanguage() }
      setContent {
        val appTexts by repository.appTexts.collectAsState()
        GalleryTheme {
          CompositionLocalProvider(
            LocalAppTexts provides appTexts,
            LocalKnowledgeBaseRepository provides repository,
          ) {
            Surface(modifier = Modifier.fillMaxSize()) {
              GalleryApp(modelManagerViewModel = modelManagerViewModel)
              // prod: offers a newer Release once, at launch.
              ReleaseUpdateOnLaunch(repository)
  
              // Fade out a "mask" that has the same color as the background of the splash screen
              // to reveal the actual app content.
              var startMaskFadeout by remember { mutableStateOf(false) }
              LaunchedEffect(Unit) { startMaskFadeout = true }
              AnimatedVisibility(
                !startMaskFadeout,
                enter = fadeIn(animationSpec = snap(0)),
                exit =
                  fadeOut(
                    animationSpec = tween(durationMillis = 400, easing = FastOutSlowInEasing)
                  ),
              ) {
                Box(
                  modifier =
                    Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background)
                )
              }
            }
          }
        }
      }

      contentSet = true
    }

    modelManagerViewModel.loadModelAllowlist()

    // Show splash screen.
    val splashScreen = installSplashScreen()

    // Set the content when the system-provided splash screen is not shown.
    //
    // This is necessary on some Android versions where the splash screen is optimized away (e.g.,
    // after a force-quit) to ensure the main content is displayed immediately and correctly.
    lifecycleScope.launch {
      delay(1000)
      if (!splashScreenAboutToExit) {
        setContent()
      }
    }

    // Cross-fade transition from the splash screen to the main content.
    //
    // The logic performs the following key actions:
    // 1. Synchronizes Timing: It calculates the remaining duration of the default icon
    //    animation. It then delays its own animations to ensure the custom fade-out begins just
    //    before the original icon animation would have finished.
    // 2. Initiates a cross-fade:
    //    - Fade out the splash screen.
    //    - Fade in the main content.
    // 3. Cleans up: An `onEnd` listener on the fade-out animator calls
    //    `splashScreenView.remove()` to properly remove the splash screen from the view hierarchy
    //    once it's fully transparent.
    splashScreen.setOnExitAnimationListener { splashScreenView ->
      splashScreenAboutToExit = true

      val now = System.currentTimeMillis()
      val iconAnimationStartMs = splashScreenView.iconAnimationStartMillis
      val duration = splashScreenView.iconAnimationDurationMillis
      val fadeOut = ObjectAnimator.ofFloat(splashScreenView.view, View.ALPHA, 1f, 0f)
      fadeOut.interpolator = DecelerateInterpolator()
      fadeOut.duration = 300L
      fadeOut.doOnEnd { splashScreenView.remove() }
      lifecycleScope.launch {
        val setContentDelay = duration - (now - iconAnimationStartMs) - 300
        if (setContentDelay > 0) {
          delay(setContentDelay)
        }
        setContent()
        fadeOut.start()
      }
    }

    enableEdgeToEdge()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      // Fix for three-button nav not properly going edge-to-edge.
      // See: https://issuetracker.google.com/issues/298296168
      window.isNavigationBarContrastEnforced = false
    }
  }

  companion object {
    private const val TAG = "AGMainActivity"
  }
}
