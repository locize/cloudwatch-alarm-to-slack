import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

process.env.UNENCRYPTED_HOOK_URL = 'https://slack.test/hook'
const { handler } = await import('../lambda.js')

let posted
let answer

beforeEach(() => {
  posted = []
  answer = { ok: true, status: 200 }
  globalThis.fetch = async (url, options) => {
    posted.push(JSON.parse(options.body))
    return answer
  }
})

const snsEvent = (message, subject = 'ALARM') => ({
  Records: [{
    EventSubscriptionArn: 'arn:aws:sns:eu-west-1:111122223333:topic:subscription',
    Sns: { Subject: subject, Timestamp: '2026-12-22T12:20:15.000Z', Message: JSON.stringify(message) }
  }]
})

const metricAlarm = {
  AlarmName: 'my-function-lambda-errors',
  AlarmDescription: null,
  NewStateValue: 'ALARM',
  OldStateValue: 'OK',
  NewStateReason: 'Threshold Crossed',
  Trigger: {
    MetricName: 'Errors',
    Statistic: 'SUM',
    ComparisonOperator: 'GreaterThanOrEqualToThreshold',
    Threshold: 1,
    DatapointsToAlarm: 1,
    EvaluationPeriods: 20,
    Period: 60
  }
}

// the example of the AWS documentation for a log alarm with a `by` clause
const logAlarm = {
  AlarmName: 'unexpected-errors',
  AlarmDescription: 'An error nobody expected',
  NewStateValue: 'ALARM',
  OldStateValue: 'OK',
  NewStateReason: '1 out of 3 contributors evaluated to ALARM',
  StateChangeTime: '2026-12-22T12:20:15.000+0000',
  AlarmContributorId: 'a1b2c3d4e5f6g7h8',
  AlarmContributorAttributes: { functionName: 'my-function' }
}

const fieldsOf = (message) => Object.fromEntries(message.attachments[0].fields.map((f) => [f.title, f.value]))

test('a metric alarm keeps its message', async () => {
  await handler(snsEvent(metricAlarm))
  const fields = fieldsOf(posted[0])
  assert.equal(fields['Alarm Name'], 'my-function-lambda-errors')
  assert.equal(fields.Trigger, 'SUM Errors GreaterThanOrEqualToThreshold 1 for 1 of 20 period(s) of 60 seconds.')
  assert.equal(fields.Reason, 'Threshold Crossed')
  assert.equal(posted[0].attachments[0].color, 'danger')
})

test('a metric alarm without M of N names its periods', async () => {
  const { DatapointsToAlarm, ...Trigger } = metricAlarm.Trigger
  await handler(snsEvent({ ...metricAlarm, NewStateValue: 'OK', Trigger: { ...Trigger, EvaluationPeriods: 1 } }))
  assert.equal(fieldsOf(posted[0]).Trigger, 'SUM Errors GreaterThanOrEqualToThreshold 1 for 1 period(s) of 60 seconds.')
  assert.equal(posted[0].attachments[0].color, 'good')
})

test('a plain text notice arrives as it is', async () => {
  const event = snsEvent({}, 'Lambda memory raised: my-function')
  event.Records[0].Sns.Message = 'my-function used 510 of 512 MB; raised to 640 MB.'
  await handler(event)
  assert.equal(posted[0].text, '*Lambda memory raised: my-function*')
  assert.equal(fieldsOf(posted[0]).Description, 'raw: my-function used 510 of 512 MB; raised to 640 MB.')
  assert.equal(posted[0].attachments[0].color, 'warning')
})

test('a log alarm names its group', async () => {
  await handler(snsEvent(logAlarm))
  assert.equal(posted.length, 1)
  assert.equal(posted[0].attachments[0].color, 'danger')
  assert.deepEqual(fieldsOf(posted[0]), {
    'Alarm Name': 'unexpected-errors',
    functionName: 'my-function',
    'Alarm Description': 'An error nobody expected',
    Reason: '1 out of 3 contributors evaluated to ALARM',
    'Old State': 'OK',
    'Current State': 'ALARM',
    'Link to Alarm': 'https://console.aws.amazon.com/cloudwatch/home?region=eu-west-1#alarmsV2:alarm/unexpected-errors'
  })
})

test('a log alarm without groups and without description works', async () => {
  const { AlarmDescription, AlarmContributorAttributes, AlarmContributorId, ...single } = logAlarm
  await handler(snsEvent({ ...single, NewStateValue: 'INSUFFICIENT_DATA' }))
  const fields = fieldsOf(posted[0])
  assert.equal(fields['Current State'], 'INSUFFICIENT_DATA')
  assert.equal('Alarm Description' in fields, false)
  assert.equal(posted[0].attachments[0].color, 'warning')
})

test('nothing but the known fields of a log alarm reaches Slack', async () => {
  await handler(snsEvent({ ...logAlarm, LogLines: ['user@example.com 10.0.0.1'], Trigger: { QueryString: 'filter secret' } }))
  const text = JSON.stringify(posted[0])
  assert.equal(text.includes('example.com'), false)
  assert.equal(text.includes('secret'), false)
})

test('a group value cannot become a mention or a link', async () => {
  await handler(snsEvent({ ...logAlarm, AlarmContributorAttributes: { projectId: '<!channel> <https://evil.test|click>' } }))
  assert.equal(fieldsOf(posted[0]).projectId, '&lt;!channel&gt; &lt;https://evil.test|click&gt;')
})

for (const [status, code] of [[403, 'invalid_token'], [410, 'channel_is_archived'], [429, 'rate_limited'], [500, 'rollup_error']]) {
  test(`a ${status} from Slack fails the run and says why`, async () => {
    answer = { ok: false, status, text: async () => code }
    await assert.rejects(handler(snsEvent(metricAlarm)), new RegExp(`Slack answered ${status}: ${code}`))
  })
}
