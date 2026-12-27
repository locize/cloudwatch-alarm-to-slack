const isDev = (name) => name.includes('-dev-') || name.endsWith('/dev')

// How long the lines of a log group are kept: shorter for dev, and shorter for edge functions, whose
// groups stand in us-east-1 and as replicas (/aws/lambda/us-east-1.<name>) in every region they ran in.
export default (name, region) => {
  if (region !== 'eu-west-1' || name.includes('/us-east-1.')) return isDev(name) ? 30 : 365
  return isDev(name) ? 180 : 731
}
