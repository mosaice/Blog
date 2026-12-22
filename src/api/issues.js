import Fetcher from './fetcher'

const {
  user,
  repository,
  perpage,
  order,
} = window.config

class Issues extends Fetcher {
  constructor() {
    super()
    this.user = user
    this.repository = repository
    this.perpage = perpage
    this.labelsNum = 3
    this.order = order === 'CREATED_AT' || order === 'UPDATED_AT' ? order : 'UPDATED_AT'
  }

  query(type, cursor) {
    let variables = `${type === 'before' ? 'last' : 'first'}: ${this.perpage}, states: OPEN, orderBy: {field: ${this.order}, direction: DESC}`

    if (cursor) {
      variables += `, ${type}: "${cursor}"`
    }

    return `{
      repository(owner: "${this.user}", name: "${this.repository}") {
        issues(${variables}) {
          pageInfo {
            hasPreviousPage
            startCursor
            hasNextPage
            endCursor
          }
          totalCount
          edges {
            node {
              number
              title
              author {
                avatarUrl
                login
                url
              }
              createdAt
              labels(first: ${this.labelsNum}) {
                edges {
                  node {
                    color
                    name
                  }
                }
              }
            }
          }
        }
      }
    }`
  }

  get(...args) {
    return this.fetch(this.query(...args))
  }

  pinned() {
    return this.fetch(`{
      repository(owner: "${this.user}", name: "${this.repository}") {
        pinnedIssues(first: 10) {
          edges {
            node {
              issue {
                number
                title
                createdAt
                author {
                  avatarUrl
                  login
                  url
                }
                labels(first: ${this.labelsNum}) {
                  edges {
                    node {
                      color
                      name
                    }
                  }
                }
              }
            }
          }
        }
      }
    }`)
  }
}

export default Issues
