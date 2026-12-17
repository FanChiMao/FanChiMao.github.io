import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';
import { ALBUM_CATEGORIES, JOURNEY_CATEGORIES } from './lib/admin-post';

/** Topics on /articles/, in filter order. */
export const articleTopics = ['denoising', 'restoration', 'low-light', 'tracking', 'video', 'audio', 'on-device'] as const;
export type ArticleTopic = (typeof articleTopics)[number];

/** A string translated into every supported locale. */
const t = z.object({ en: z.string(), 'zh-tw': z.string(), 'zh-cn': z.string(), ja: z.string() });
const tList = z.object({ en: z.array(z.string()), 'zh-tw': z.array(z.string()), 'zh-cn': z.array(z.string()), ja: z.array(z.string()) });
/** Path relative to src/assets, resolved at build time by lib/assets.ts. */
const asset = z.string();

const experience = defineCollection({
  loader: glob({ pattern: '*.json', base: './src/content/experience' }),
  schema: z.object({
    order: z.number(),
    start: z.number(),
    end: z.number().nullable(),
    company: t,
    role: t,
    /** Department, location and start date line. */
    org: t.optional(),
    description: t,
    /** Products worked on within this role, newest first. */
    products: z.array(z.object({ name: z.string(), period: z.string(), focus: t, points: tList })).optional(),
    /** Other contributions in this role. */
    highlights: tList.optional(),
    tags: z.array(z.string()),
  }),
});


const patents = defineCollection({
  loader: glob({ pattern: '*.json', base: './src/content/patents' }),
  schema: z.object({
    order: z.number(),
    title: t,
    /** Publication (grant) number, e.g. TWM681536U */
    publicationNumber: z.string(),
    applicationNumber: z.string(),
    filingDate: z.iso.date(),
    publicationDate: z.iso.date(),
    applicant: z.string(),
    /** Fill in only once the permanent public URL has been verified. */
    officialUrl: z.url().nullable(),
  }),
});


const competitions = defineCollection({
  loader: glob({ pattern: '*.json', base: './src/content/competitions' }),
  schema: z.object({
    order: z.number(),
    year: z.number(),
    title: t,
    description: t,
    /** Team results must be labelled as such, e.g. "Team result: 2nd of 286". */
    achievement: t.optional(),
    repo: z.url(),
    /** Certificate / award image, opened in the media dialog */
    certificate: asset.optional(),
    /** YouTube video id for a demo button */
    video: z.string().optional(),
    /** Photos; without them the card shows an icon placeholder. */
    images: z.array(asset).optional(),
    icon: z.string().optional(),
    /** AI Lab tools that run this work in the browser: "tool" or "tool/model". */
    lab: z.array(z.string()).optional(),
  }),
});

const publications = defineCollection({
  loader: glob({ pattern: '*.json', base: './src/content/publications' }),
  schema: z.object({
    order: z.number(),
    year: z.number(),
    venueShort: z.string(),
    award: z.boolean().optional(),
    venue: t,
    title: t,
    /** Trusted HTML (authored in this repo). */
    abstract: t,
    /** One-line core idea, shown above the abstract. */
    highlight: t.optional(),
    /**
     * DOIs used to look up citation counts on OpenAlex. List one per OpenAlex record:
     * a preprint indexed separately from the published version gets its own entry.
     */
    dois: z.array(z.string()).optional(),
    links: z.object({
      paper: z.url(),
      arxiv: z.url().optional(),
      code: z.url().optional(),
      /** YouTube video id */
      video: z.string().optional(),
    }),
    /** Animated preview served from /public */
    media: z.string().optional(),
    extraImage: z.object({ src: asset, thumb: asset }).optional(),
    /** AI Lab tools that run this work in the browser: "tool" or "tool/model" (the model preselected). */
    lab: z.array(z.string()).optional(),
  }),
});

const education = defineCollection({
  loader: glob({ pattern: '*.json', base: './src/content/education' }),
  schema: z.object({
    order: z.number(),
    period: z.string(),
    degree: t,
    school: t,
    /** Trusted HTML */
    description: t,
  }),
});

/** Gallery filter categories (labels live in i18n/personal.ts). */
/** A string shared by all languages, or one per language. */
const textOrT = z.union([z.string(), t]);

export const albumCategories = ALBUM_CATEGORIES;

const albums = defineCollection({
  loader: glob({ pattern: '*.json', base: './src/content/albums' }),
  schema: z.object({
    order: z.number(),
    emoji: z.string(),
    /** One or more filter categories; an album shows under each. */
    categories: z.array(z.enum(albumCategories)).min(1),
    draft: z.boolean().optional(),
    title: t,
    cover: asset,
    photos: z.array(
      z.object({
        src: asset,
        /** Legacy free-form lines: first line is the heading, the rest the body. */
        caption: z.array(z.string()).default([]),
        /** Optional; a plain string is used for every language. */
        title: textOrT.optional(),
        description: textOrT.optional(),
        /** Below are written by `npm run photos` from EXIF; edit freely. */
        taken: z.iso.date().optional(),
        exif: z
          .object({ camera: z.string(), lens: z.string(), focalLength: z.number(), aperture: z.number(), shutter: z.string(), iso: z.number() })
          .partial()
          .optional(),
        link: z.url().optional(),
      }),
    ),
  }),
});

/**
 * One photo or video in a post. Photos, posters and short clips are in the R2 bucket behind
 * media.52hzfan.com ("/media/<kind>/<id>-<name>", see src/lib/media.ts; photos come with
 * -480/-800/-1200 copies); a path without "/media/" is still read from src/assets. Clips play
 * like an IG video (muted loop by default); long videos are YouTube embeds.
 */
const media = z.discriminatedUnion('type', [
  z.object({ type: z.literal('image'), src: asset, alt: textOrT.optional() }),
  z.object({
    type: z.literal('video'),
    /** Site path, e.g. "/media/ajie/first-day.mp4" -> https://media.52hzfan.com/ajie/first-day.mp4 (src/lib/media.ts). */
    src: z.string().startsWith('/media/'),
    /** Still frame shown before playing ("/media/..." in R2, or a path under src/assets). */
    poster: asset,
    /** Play muted on a loop like an IG clip (default), or show controls with sound. */
    loop: z.boolean().default(true),
    alt: textOrT.optional(),
  }),
  z.object({ type: z.literal('youtube'), id: z.string(), poster: asset.optional(), alt: textOrT.optional() }),
]);

/** Ajie, the orange tabby: posts shown as an IG-style profile grid. */
const ajie = defineCollection({
  loader: glob({ pattern: '*.json', base: './src/content/ajie' }),
  schema: z
    .object({
    /** Last day the post covers (posts are written up after a stretch of days). Sorts the grid. */
    date: z.iso.date(),
    /** First day the post covers, when it is a period, e.g. 2025-10-05 for "5 to 11 October". */
    from: z.iso.date().optional(),
    /** Short headline shown at the top of the post (falls back to Ajie's name). */
    title: textOrT.optional(),
    media: z.array(media).min(1),
    /** Illustrated cover: the grid thumbnail and the first slide of the post. */
    cover: z.object({ src: asset, alt: textOrT.optional() }).optional(),
    caption: textOrT,
    location: textOrT.optional(),
    /** Pinned posts stay at the front of the grid. */
    pinned: z.boolean().optional(),
    draft: z.boolean().optional(),
    })
    .refine((d) => !d.from || d.from <= d.date, { message: '`from` must be on or before `date`', path: ['from'] }),
});

/** Shared with the admin page and its Worker (src/lib/admin-post.ts). */
export const journeyCategories = JOURNEY_CATEGORIES;

/** The Journey: first times and journeys worth remembering, on a timeline. */
const journey = defineCollection({
  loader: glob({ pattern: '*.json', base: './src/content/journey' }),
  schema: z.object({
    date: z.iso.date(),
    category: z.enum(journeyCategories),
    title: textOrT,
    /** Shorter title for the globe pin (the full title is in the panel and the timeline). */
    short: textOrT.optional(),
    place: textOrT.optional(),
    /** Where it happened, for the globe view: one point, as precise as you like (decimal degrees). */
    coords: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }).optional(),
    /** A result worth showing, e.g. "4:28:10" or "18 m". */
    stat: z.string().optional(),
    media: z.array(media).default([]),
    story: textOrT,
    draft: z.boolean().optional(),
  }),
});

/**
 * Aerial (drone) films, shown in their own theatre on the gallery page. One JSON per flight:
 * src/content/aerials/<date>-<slug>.json. The film is a clip in R2 ("/media/aerial/<id>-<name>.mp4",
 * played with controls and sound) or a YouTube video; the HUD fields are optional facts of the flight.
 */
const aerials = defineCollection({
  loader: glob({ pattern: '*.json', base: './src/content/aerials' }),
  schema: z
    .object({
      /** Day of the flight; leave out if unknown (sorted last, no date on the HUD). */
      date: z.iso.date().optional(),
      title: textOrT,
      place: textOrT.optional(),
      /** Take-off point, shown on the HUD (decimal degrees). */
      coords: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }).optional(),
      /** The film: a clip in R2, or a YouTube video id. */
      video: z.discriminatedUnion('type', [
        z.object({ type: z.literal('clip'), src: z.string().startsWith('/media/') }),
        z.object({ type: z.literal('youtube'), id: z.string() }),
      ]),
      /** Shape of the picture itself (not of YouTube's player): 16:9 (default), 4:3, 4:5, or 9:16 for vertical films and Shorts. */
      aspect: z.enum(['16:9', '4:3', '4:5', '9:16']).default('16:9'),
      /** Order among flights without a date: higher first, so a new flight takes the next number and shows at the top. */
      order: z.number().optional(),
      /** Still frame ("/media/..." in R2 or a path under src/assets). Optional for YouTube (its thumbnail is used). */
      poster: asset.optional(),
      /** A few silent seconds ("/media/....mp4", muted loop) playing on the stage before Play is pressed. */
      preview: z.string().startsWith('/media/').optional(),
      /** e.g. "DJI Mini 4 Pro". */
      drone: z.string().optional(),
      /** Highest altitude above take-off, in metres. */
      altitude: z.number().nonnegative().optional(),
      /** e.g. "4K · 60fps · D-Log M". */
      specs: z.string().optional(),
      story: textOrT.optional(),
      /** Featured flights come first, before the newest. */
      featured: z.boolean().optional(),
      draft: z.boolean().optional(),
    })
    .refine((d) => d.poster || d.video.type === 'youtube', { message: 'a clip needs a `poster`', path: ['poster'] }),
});

/**
 * Technical articles: src/content/articles/<slug>/<lang>.md, one file per language (all four are
 * required, see lib/articles.ts). Figures sit next to them (./images/...) and are optimised at build.
 */
const articles = defineCollection({
  loader: glob({ pattern: '*/*.md', base: './src/content/articles' }),
  schema: ({ image }) =>
    z.object({
      title: z.string(),
      /** One or two sentences: the meta description and the card text. */
      description: z.string(),
      date: z.iso.date(),
      updated: z.iso.date().optional(),
      /** The AI model that helped write it, listed after the author (see coAuthors in i18n/articles.ts). */
      coAuthor: z.enum(['claude', 'gpt']).default('claude'),
      /** One topic per article, for the list page's filter (labels in i18n/articles.ts). */
      topic: z.enum(articleTopics),
      tags: z.array(z.string()).default([]),
      /** Card and share image (also the og:image). */
      cover: image(),
      coverAlt: z.string(),
      /**
       * Where readers can try it: AI Lab addresses such as "denoise/sunet-awgn". Several (one model
       * with weights for different tasks) give one button per task.
       */
      lab: z
        .union([z.string(), z.array(z.string()).min(1)])
        .optional()
        .transform((v) => (v === undefined ? [] : Array.isArray(v) ? v : [v])),
      /** The paper and code the article is about. */
      links: z
        .object({
          paper: z.url().optional(),
          arxiv: z.url().optional(),
          code: z.url().optional(),
          /** A talk or explainer video. */
          video: z.url().optional(),
          slides: z.url().optional(),
          /** A written report, such as a competition write-up. */
          report: z.url().optional(),
          /** A patent based on the work. */
          patent: z.url().optional(),
          /** Another place to try it, e.g. a Hugging Face Space. */
          demo: z.url().optional(),
        })
        .default({}),
      draft: z.boolean().optional(),
    }),
});

export const collections = { experience, competitions, publications, patents, education, albums, ajie, journey, aerials, articles };
