// The release package replaces the source revision with the verified packaging source.
export const deployment = Object.freeze({
  version:'V2.1',
  repo:'zcl52500-arch/youth-from-vocational-schools',
  branch:'main',
  sourceRevision:'a9a0c61b4cfdfc6af7adc1327d85d4a3970f346d'
})

const site = new URL('../',import.meta.url)
export const draftDatabase = 'hope-exhibition-v2:'+deployment.repo+':'+site.pathname
export const previewChannel = draftDatabase+':publication-preview'

export function requirePublicationTarget(repo,branch) {
  if (repo!==deployment.repo || branch!==deployment.branch) {
    throw Error('发布目标必须是本站配置的 '+deployment.repo+' / '+deployment.branch+'。')
  }
  if (site.hostname.endsWith('.github.io')) {
    const [owner,project] = deployment.repo.split('/')
    if (site.hostname!==owner+'.github.io' || site.pathname!=='/'+project+'/') {
      throw Error('当前 GitHub Pages 地址与本站发布配置不一致，已停止提交。')
    }
  }
}

export const versionText = () => deployment.version+' · '+deployment.sourceRevision.slice(0,7)
