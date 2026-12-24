import { createServer } from 'node:http';
import { GENIE_PORT, PEOPLE } from './people';

/** What the stand-in answers to every question. */
export const ANSWER = 'This is a made-up answer.';

const SUMMARY = {
  columns: [
    { name: 'city', type_name: 'STRING' },
    { name: 'stores', type_name: 'LONG' },
  ],
  rows: [
    ['Northfield', '4'],
    ['Lakeside', '3'],
  ],
};

/**
 * Answers the few Genie calls that AppKit makes, always with the same made-up answer.
 * It refuses anyone but the signed-in person, so a call made as the app itself would fail.
 */
export function startFakeGenie() {
  const server = createServer((req, res) => {
    const reply = (status: number, body: object) => {
      res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    };
    const [, spaceId, rest] = /^\/api\/2\.0\/genie\/spaces\/([^/]+)\/([^?]+)/.exec(req.url ?? '') ?? [];
    if (req.headers.authorization !== `Bearer ${PEOPLE.requester['x-forwarded-access-token']}`) {
      return reply(401, { message: 'Not signed in' });
    }
    const ids = { space_id: spaceId, conversation_id: 'conversation-1', message_id: 'message-1' };

    if (rest === 'start-conversation') return reply(200, ids);
    if (rest === 'conversations/conversation-1/messages/message-1') {
      return reply(200, {
        ...ids,
        status: 'COMPLETED',
        content: 'Question',
        attachments: [
          { attachment_id: 'text-1', text: { content: ANSWER } },
          {
            attachment_id: 'query-1',
            query: { title: 'Stores by city', query: 'SELECT city, count(*) FROM stores', statement_id: 'statement-1' },
          },
        ],
      });
    }
    if (rest?.endsWith('/attachments/query-1/query-result')) {
      return reply(200, {
        statement_response: {
          statement_id: 'statement-1',
          status: { state: 'SUCCEEDED' },
          manifest: { schema: { columns: SUMMARY.columns } },
          result: { data_array: SUMMARY.rows },
        },
      });
    }
    return reply(404, { message: `The stand-in has no answer for ${req.method} ${req.url}` });
  });
  server.listen(GENIE_PORT, '127.0.0.1');
}
