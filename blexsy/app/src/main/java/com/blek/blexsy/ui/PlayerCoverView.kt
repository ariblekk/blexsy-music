package com.blek.blexsy.ui

import androidx.compose.animation.AnimatedVisibilityScope
import androidx.compose.animation.ExperimentalSharedTransitionApi
import androidx.compose.animation.SharedTransitionScope
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.PageSize
import androidx.compose.foundation.pager.PagerState
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.draw.clip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.key
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import kotlinx.coroutines.flow.collect
import kotlinx.coroutines.flow.drop
import kotlin.math.absoluteValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.blek.blexsy.R
import com.blek.blexsy.model.Track

/** Artwork panel: large cover, title / artist line and the more-options button. */
@OptIn(ExperimentalSharedTransitionApi::class)
@Composable
internal fun PlayerCoverView(
    track: Track,
    queue: List<Track>,
    pager: PagerState,
    onPlayAtIndex: (Int) -> Unit,
    onMoreClick: () -> Unit,
    onArtistClick: (() -> Unit)?,
    sharedScope: SharedTransitionScope,
    animatedVisibilityScope: AnimatedVisibilityScope,
    isFavorite: Boolean = false,
    onToggleFavorite: (() -> Unit)? = null
) {
    Column(modifier = Modifier.fillMaxSize()) {
        PlayerHeaderLabel(
            text = stringResource(R.string.player_header_now_playing),
            sharedScope = sharedScope,
            animatedVisibilityScope = animatedVisibilityScope,
            bottomPadding = 8.dp
        )

        BoxWithConstraints(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth(),
            contentAlignment = Alignment.Center
        ) {
            val coverSize = minOf(maxWidth * 0.78f, maxHeight * 0.78f)
            val currentIndex = queue.indexOfFirst { it.id == track.id }
            val covers = if (currentIndex >= 0) queue else listOf(track)
            // Recenter on actual playback changes, including next/previous and remote updates.
            key(track.id, covers.map { it.id }) {
                val initialPage = currentIndex.coerceAtLeast(0)
                LaunchedEffect(pager) {
                    snapshotFlow { pager.settledPage }.drop(1).collect { page ->
                        if (page != initialPage) onPlayAtIndex(page)
                    }
                }
                HorizontalPager(
                    state = pager,
                    pageSize = PageSize.Fixed(coverSize),
                    contentPadding = PaddingValues(horizontal = (maxWidth - coverSize) / 2),
                    pageSpacing = 10.dp,
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier.fillMaxWidth().height(coverSize)
                ) { page ->
                    val distance = ((pager.currentPage - page) + pager.currentPageOffsetFraction)
                        .absoluteValue.coerceIn(0f, 1f)
                    Box(
                        modifier = Modifier
                            .size(coverSize)
                            .graphicsLayer {
                                scaleX = 1f - distance * 0.08f
                                scaleY = scaleX
                                alpha = 1f - distance * 0.28f
                            }
                            .clip(RoundedCornerShape(12.dp))
                            .semantics { contentDescription = covers[page].displayTitle }
                    ) {
                        CoverImage(
                            url = covers[page].image,
                            size = 0,
                            shapeRadius = 12,
                            modifier = Modifier.fillMaxSize()
                        )
                    }
                }
            }
        }

        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(start = 20.dp, end = 20.dp, top = 12.dp, bottom = 4.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            with(sharedScope) {
                Column(
                    modifier = Modifier
                        .weight(1f)
                        .sharedBounds(
                            sharedContentState = rememberSharedContentState(key = "player_track_info_${track.id}"),
                            animatedVisibilityScope = animatedVisibilityScope
                        )
                ) {
                    Text(
                        text = track.displayTitle,
                        style = BlexsyTypography.Title.copy(
                            fontSize = 21.sp,
                            lineHeight = 26.sp,
                            fontWeight = FontWeight.Bold
                        ),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    Spacer(modifier = Modifier.height(2.dp))
                    Text(
                        text = track.artist,
                        style = BlexsyTypography.Subtitle.copy(
                            fontSize = 14.sp,
                            color = if (onArtistClick != null) BlexsyColors.TextPrimary
                            else BlexsyColors.TextSecondary
                        ),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = if (onArtistClick != null) {
                            Modifier.clickable(onClick = onArtistClick)
                        } else Modifier
                    )
                }

                if (onToggleFavorite != null) {
                    IconButton(
                        onClick = onToggleFavorite,
                        modifier = Modifier.size(40.dp)
                    ) {
                        Icon(
                            imageVector = if (isFavorite) IcCheckCircleFilled else IcPlusCircleOutline,
                            contentDescription = stringResource(if (isFavorite) R.string.player_remove_favorite else R.string.player_save_favorite),
                            tint = if (isFavorite) BlexsyColors.Primary else BlexsyColors.TextPrimary,
                            modifier = Modifier.size(24.dp)
                        )
                    }
                }

                IconButton(
                    onClick = onMoreClick,
                    modifier = Modifier
                        .size(40.dp)
                        .sharedBounds(
                            sharedContentState = rememberSharedContentState(key = "player_more_options"),
                            animatedVisibilityScope = animatedVisibilityScope
                        )
                ) {
                    Icon(
                        imageVector = IcDotsThree,
                        contentDescription = stringResource(R.string.a11y_more_options),
                        tint = BlexsyColors.TextPrimary,
                        modifier = Modifier.size(22.dp)
                    )
                }
            }
        }
    }
}
