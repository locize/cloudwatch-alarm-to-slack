import { execFile } from 'child_process'
import { promisify } from 'util'
import retentionDays from './retentionDays.js'

// Lambda creates the log group of a new function without a retention, so its lines would stay for
// ever. This sets one, in every region, only where none is set: a value chosen by hand is never touched.
// Not part of `npm run deploy`: it changes all log groups of the account. Our deploy script runs it, as a
// new function needs a deploy of this repository anyway, for its alarm (updateAlarms.js).
// A region that does not answer (me-south-1 on 2026-12-27) held the deploy for six minutes with the default of 60 seconds.
const run = promisify(execFile)
const aws = async (...args) => (await run('aws', [...args, '--cli-connect-timeout', '5'], { maxBuffer: 8 * 1024 * 1024 })).stdout

try {
  const regions = (await aws('ec2', 'describe-regions', '--query', 'Regions[].RegionName', '--output', 'text')).trim().split(/\s+/)
  await Promise.all(regions.map(async (region) => {
    try {
      const { logGroups } = JSON.parse(await aws('logs', 'describe-log-groups', '--region', region, '--output', 'json'))
      for (const { logGroupName } of logGroups.filter((lg) => !lg.retentionInDays)) {
        const days = retentionDays(logGroupName, region)
        await aws('logs', 'put-retention-policy', '--region', region, '--log-group-name', logGroupName, '--retention-in-days', String(days))
        console.log(`retention: set ${days}d on ${region} ${logGroupName}`)
      }
    } catch (e) {
      console.error(`retention sweep failed for ${region}: ${e.message}`) // never blocks the deploy
    }
  }))
} catch (e) {
  console.error(`retention sweep skipped: ${e.message}`)
}
