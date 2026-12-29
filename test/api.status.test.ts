import { test, expect } from 'vitest';
import { processMedia } from '@fxembed/atmosphere/helpers/media';
import type { APITwitterStatus } from '../src/realms/api/schemas';
import type { SocialConversation, SocialThread } from '../src/types/apiStatus';
import { app } from '../src/worker';
import { botHeaders, twitterBaseUrl } from './helpers/data';
import harness from './helpers/harness';
import tweetMock from './mocks/TweetResultByRestId/1848831595014459513.json';

/** Legacy `/status/:id` JSON envelope (global `TweetAPIResponse` is not a module export). */
type TweetAPIEnvelope = {
  code: number;
  message: string;
  tweet?: APITwitterStatus;
};

test('API fetch basic Status', async () => {
  const result = await app.request(
    new Request('https://api.fxtwitter.com/status/20', {
      method: 'GET',
      headers: botHeaders
    }),
    undefined,
    harness
  );
  expect(result.status).toEqual(200);
  const response = (await result.json()) as TweetAPIEnvelope;
  expect(response).toBeTruthy();
  expect(response.code).toEqual(200);
  expect(response.message).toEqual('OK');

  const status = response.tweet!;
  expect(status).toBeTruthy();
  expect(status.url).toEqual(`${twitterBaseUrl}/jack/status/20`);
  expect(status.id).toEqual('20');
  expect(status.text).toEqual('just setting up my twttr');
  expect(status.author.screen_name?.toLowerCase()).toEqual('jack');
  expect(status.author.id).toEqual('12');
  expect(status.author.name).toBeTruthy();
  expect(status.author.avatar_url).toBeTruthy();
  expect(status.author.banner_url).toBeTruthy();
  // The reply count now returns 0 as of some time between Sep 17-19 2024 from guest API. No idea why.
  // expect(status.replies).toBeGreaterThan(0);
  // @ts-expect-error retweets only in legacy API
  expect(status.retweets).toBeGreaterThan(0);
  expect(status.likes).toBeGreaterThan(0);
  expect(status.bookmarks).toBeGreaterThan(0);
  expect(status.quotes).toEqual(2886);
  // @ts-expect-error twitter_card only in legacy API
  expect(status.twitter_card).toEqual('tweet');
  expect(status.created_at).toEqual('Tue Mar 21 20:50:14 +0000 2006');
  expect(status.created_timestamp).toEqual(1142974214);
  expect(status.lang).toEqual('en');
  expect(status.replying_to).toBeNull();
});

test('API fetch Status with community', async () => {
  const result = await app.request(
    new Request('https://api.fxtwitter.com/status/1964084223871971826', {
      method: 'GET',
      headers: botHeaders
    }),
    undefined,
    harness
  );
  expect(result.status).toEqual(200);
  const response = (await result.json()) as TweetAPIEnvelope;
  expect(response).toBeTruthy();
  expect(response.code).toEqual(200);
  expect(response.message).toEqual('OK');

  const status = response.tweet!;
  expect(status).toBeTruthy();
  expect(status.id).toEqual('1964084223871971826');
  expect(status.quotes).toEqual(33);

  expect(status.community).toBeTruthy();
  const community = status.community!;
  expect(community.id).toEqual('1506777270324764673');
  expect(community.name).toEqual('Fox Twitter');
  expect(community.description).toEqual('Fox superiority');
  expect(community.created_at).toEqual(new Date(1648078670474).toISOString());
  expect(community.search_tags).toEqual([]);
  expect(community.is_nsfw).toEqual(false);
  expect(community.topic).toEqual('Animals');
  expect(community.join_policy).toEqual('Open');
  expect(community.invites_policy).toEqual('MemberInvitesAllowed');
  expect(community.is_pinned).toEqual(false);

  expect(community.admin).toBeTruthy();
  expect(community.admin?.id).toEqual('1194627934495092736');
  expect(community.admin?.screen_name?.toLowerCase()).toEqual('shreddyfox');

  expect(community.creator).toBeTruthy();
  expect(community.creator?.id).toEqual('1194627934495092736');
  expect(community.creator?.screen_name?.toLowerCase()).toEqual('shreddyfox');
});

test('API v2 /2/status includes quote count', async () => {
  const result = await app.request(
    new Request('https://api.fxtwitter.com/2/status/20', {
      method: 'GET',
      headers: botHeaders
    }),
    undefined,
    harness
  );
  expect(result.status).toEqual(200);
  const body = (await result.json()) as SocialThread;
  expect(body.code).toEqual(200);
  expect(body.status?.quotes).toEqual(2886);
});

const taggedUsers = [{ id: '111', name: 'Fake Person', screen_name: 'fake_person' }];

const [photo] = tweetMock.data.tweetResult.result.legacy.extended_entities.media;
const video = {
  ...photo,
  type: 'video',
  video_info: {
    aspect_ratio: [16, 9],
    duration_millis: 1000,
    variants: [
      { bitrate: 1, content_type: 'video/mp4', url: 'https://video.twimg.com/fake/vid.mp4' }
    ]
  }
};
const taggedFeatures = {
  all: {
    tags: [{ name: 'Fake Person', screen_name: 'fake_person', type: 'user', user_id: '111' }]
  }
};
const taggedGif = { ...video, type: 'animated_gif', features: taggedFeatures };

const taggedMediaHarness = {
  TwitterProxy: {
    fetch: async (request: string) => {
      if (!new URL(request).pathname.endsWith('/TweetResultByRestId')) {
        return harness.TwitterProxy.fetch(request);
      }

      const mock = structuredClone(tweetMock);
      mock.data.tweetResult.result.rest_id = '991020';
      mock.data.tweetResult.result.legacy.id_str = '991020';
      mock.data.tweetResult.result.legacy.conversation_id_str = '991020';
      const media = [
        { ...photo, features: taggedFeatures },
        photo,
        { ...video, features: taggedFeatures },
        video,
        taggedGif
      ];
      Object.assign(mock.data.tweetResult.result.legacy.extended_entities, { media });

      return Response.json(mock);
    }
  }
};

test.each([
  ['v1', '/status/991020', 'tweet'],
  ['v2', '/2/status/991020', 'status']
] as const)('API %s exposes tagged_users on tagged media', async (_version, path, key) => {
  const result = await app.request(
    new Request(`https://api.fxtwitter.com${path}`, { headers: botHeaders }),
    undefined,
    taggedMediaHarness
  );
  expect(result.status).toEqual(200);
  const { media } = ((await result.json()) as Record<typeof key, APITwitterStatus>)[key];

  const tagsOf = (items: object[] = []) =>
    items.map(item => ('tagged_users' in item ? item.tagged_users : 'absent'));

  expect(media.all?.map(item => item.type)).toEqual(['photo', 'photo', 'video', 'video', 'gif']);
  expect(tagsOf(media.all)).toEqual([taggedUsers, 'absent', taggedUsers, 'absent', taggedUsers]);
  expect(tagsOf(media.photos)).toEqual([taggedUsers, 'absent']);
  expect(tagsOf(media.videos)).toEqual([taggedUsers, 'absent', taggedUsers]);
});

test('processMedia keeps tagged_users on transcoded GIFs', () => {
  const host = { t: (key: string) => key, shouldTranscodeGif: () => true };
  const media = processMedia(host, taggedGif as unknown as TweetMedia);

  expect(media).not.toHaveProperty('formats');
  expect(media).toHaveProperty('tagged_users', taggedUsers);
});

test.each([
  ['another account', '1862535163156082688', 'AmX_ZaxTr', 1],
  ['an account that is gone', '404', 'i', 1],
  ['an account that X does not answer about', '408', 'i', 1],
  ['the author', tweetMock.data.tweetResult.result.core.user_results.result.rest_id, 'SpaceX', 0]
])(
  'names the owner of shared media that X links without a handle: %s',
  async (_owner, ownerId, handle, lookups) => {
    const asked: string[] = [];
    const env = {
      TwitterProxy: {
        fetch: async (request: string) => {
          const { pathname } = new URL(request);

          if (/User(Result)?ByRestId$/.test(pathname)) {
            asked.push(pathname);
            if (ownerId === '408') return new Promise<Response>(() => undefined);
            const user = {
              ...tweetMock.data.tweetResult.result.core.user_results.result,
              rest_id: ownerId
            };
            return Response.json({
              data:
                ownerId === '404'
                  ? {}
                  : { user: { result: { ...user, core: { ...user.core, screen_name: handle } } } }
            });
          }
          if (!pathname.endsWith('/TweetResultByRestId'))
            return harness.TwitterProxy.fetch(request);

          const mock = structuredClone(tweetMock);
          mock.data.tweetResult.result.rest_id = '991021';
          mock.data.tweetResult.result.legacy.id_str = '991021';
          const media = [
            {
              ...taggedGif,
              expanded_url: 'https://x.com/i/status/2137672392860389458/photo/1',
              source_status_id_str: '2137672392860389458',
              source_user_id_str: ownerId
            }
          ];
          Object.assign(mock.data.tweetResult.result.legacy.extended_entities, { media });

          return Response.json(mock);
        }
      }
    };
    const result = await app.request(
      new Request('https://api.fxtwitter.com/2/status/991021', {
        headers: botHeaders
      }),
      undefined,
      env
    );
    const { status } = (await result.json()) as { status: APITwitterStatus };

    expect(status.raw_text.facets.filter(({ type }) => type === 'media')).toMatchObject([
      { replacement: `https://x.com/${handle}/status/2137672392860389458/photo/1` }
    ]);
    expect(asked.length > 0).toBe(lookups > 0);
  }
);

test('API v2 /2/status rejects non-numeric id with 400', async () => {
  const result = await app.request(
    new Request('https://api.fxtwitter.com/2/status/abc', {
      method: 'GET',
      headers: botHeaders
    }),
    undefined,
    harness
  );
  expect(result.status).toEqual(400);
  const body = (await result.json()) as { code?: number; message?: string };
  expect(body.code).toEqual(400);
  expect(typeof body.message).toBe('string');
  expect(body.message?.length).toBeGreaterThan(0);
});

test('API v2 /2/thread includes quote count on focal status', async () => {
  const result = await app.request(
    new Request('https://api.fxtwitter.com/2/thread/20', {
      method: 'GET',
      headers: botHeaders
    }),
    undefined,
    harness
  );
  expect(result.status).toEqual(200);
  const body = (await result.json()) as SocialThread;
  expect(body.code).toEqual(200);
  expect(body.status?.quotes).toEqual(2886);
});

test('API v2 /2/conversation returns the next replies for a cursor', async () => {
  // A reply page from TweetDetail does not repeat the focal tweet (#2087)
  const result = await app.request(
    new Request('https://api.fxtwitter.com/2/conversation/20?cursor=next-page', {
      method: 'GET',
      headers: botHeaders
    }),
    undefined,
    harness
  );
  expect(result.status).toEqual(200);
  const body = (await result.json()) as SocialConversation;
  expect(body.code).toEqual(200);
  expect(body.status?.id).toEqual('20');
  expect(body.thread?.map(status => status.id)).toEqual(['20']);
  expect(body.replies?.map(status => status.id)).toEqual(['21']);
  expect(body.cursor?.bottom).toEqual('next-page-cursor');
});

test('API v2 /2/conversation keeps a cursor page when the focal lookup fails', async () => {
  // 991500 is suspended, so only the reply page is available
  const result = await app.request(
    new Request('https://api.fxtwitter.com/2/conversation/991500?cursor=next-page', {
      method: 'GET',
      headers: botHeaders
    }),
    undefined,
    harness
  );
  expect(result.status).toEqual(200);
  const body = (await result.json()) as SocialConversation;
  expect(body.code).toEqual(200);
  expect(body.status).toBeNull();
  expect(body.thread).toEqual([]);
  expect(body.replies?.map(status => status.id)).toEqual(['21']);
  expect(body.cursor?.bottom).toEqual('next-page-cursor');
});

test('API v2 /2/conversation includes quote count on focal status', async () => {
  const result = await app.request(
    new Request('https://api.fxtwitter.com/2/conversation/20', {
      method: 'GET',
      headers: botHeaders
    }),
    undefined,
    harness
  );
  expect(result.status).toEqual(200);
  const body = (await result.json()) as SocialConversation;
  expect(body.code).toEqual(200);
  expect(body.status?.quotes).toEqual(2886);
});

test('API gives the whole text of a long post that an account may not reply to', async () => {
  const text = `${'word '.repeat(60)}end`;
  const post = structuredClone(
    tweetMock.data.tweetResult.result
  ) as unknown as GraphQLTwitterStatus;
  post.note_tweet = {
    is_expandable: true,
    note_tweet_results: {
      result: {
        entity_set: { hashtags: [], symbols: [], urls: [], user_mentions: [] },
        text
      }
    }
  } as unknown as GraphQLTwitterStatus['note_tweet'];
  const wrapped = { __typename: 'TweetWithVisibilityResults', tweet: post };
  const result = await app.request(
    new Request('https://api.fxtwitter.com/status/1848831595014459513', { headers: botHeaders }),
    undefined,
    {
      TwitterProxy: {
        fetch: async (url: string) =>
          new Response(
            JSON.stringify({
              data: {
                tweetResult: url.includes('TweetResultsByRestIds')
                  ? [{ result: wrapped }]
                  : { result: wrapped }
              }
            })
          )
      }
    }
  );
  const { tweet } = (await result.json()) as TweetAPIEnvelope;

  expect(tweet?.text).toEqual(text);
  expect(tweet?.is_note_tweet).toBe(true);
});
