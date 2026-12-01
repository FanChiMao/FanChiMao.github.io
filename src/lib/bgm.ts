/**
 * Background music for the personal world (see components/personal/MusicPlayer.astro).
 *
 * Used with the permission of DUGGY MUSIC, on the condition that the source is
 * clearly credited: keep `artist` and `youtube` filled in and visible in the player.
 */
export const bgm = {
  title: 'Stay In Memories',
  artist: 'DUGGY MUSIC',
  /** Files live in public/media/music/. */
  src: '/media/music/stay-in-memories.mp3',
  /** Square artwork (a starfield crop of the video thumbnail). Empty shows a placeholder tile. */
  cover: '/media/music/stay-in-memories.webp',
  /** The original upload, linked from the player as the credited source. */
  youtube: 'https://www.youtube.com/watch?v=Tpj3Ode8eAI',
  /** Starting volume, 0 to 1. Background music should sit under the page, not over it. */
  volume: 0.45,
};
