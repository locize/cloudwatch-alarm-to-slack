import { test } from 'node:test'
import assert from 'node:assert/strict'
import retentionDays from '../retentionDays.js'

test('a function in eu-west-1 keeps its lines for two years, on dev for half a year', () => {
  assert.equal(retentionDays('/aws/lambda/my-prod-api', 'eu-west-1'), 731)
  assert.equal(retentionDays('/aws/lambda/my-dev-api', 'eu-west-1'), 180)
  assert.equal(retentionDays('API-Gateway-Execution-Logs_x/dev', 'eu-west-1'), 180)
})

test('an edge function keeps them for a year, on dev for a month, in its home region and as a replica', () => {
  assert.equal(retentionDays('/aws/lambda/my-prod-authorizer', 'us-east-1'), 365)
  assert.equal(retentionDays('/aws/lambda/my-dev-authorizer', 'us-east-1'), 30)
  assert.equal(retentionDays('/aws/lambda/us-east-1.my-prod-authorizer', 'eu-west-1'), 365)
  assert.equal(retentionDays('/aws/lambda/us-east-1.my-dev-authorizer', 'ap-south-1'), 30)
})
