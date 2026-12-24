import { buildSchema } from 'graphql';

export const schema = buildSchema(`
  type Query {
    me: Me!
    datasets(first: Int = 20, after: ID): DatasetPage!
    agents(first: Int = 20, after: ID): AgentPage!
    "Your own requests. Data owners also see requests for their datasets, and admins see all."
    requests(first: Int = 20, after: ID): RequestPage!
    "Requests by the week they were made, oldest first, and what was decided. Data owners see their datasets, and admins see all."
    requestCounts(weeks: Int = 8): [WeekCount!]!
    "Admins only."
    auditLog(first: Int = 20, after: ID): AuditPage!
  }

  "Send one per call. Grants and revokes run in Unity Catalog as you."
  type Mutation {
    "Requesters only."
    requestAccess(datasetId: ID!, reason: String!): Request!
    "The dataset's owner or an admin, but never the person who asked. Approving also grants access."
    approve(id: ID!): Request!
    reject(id: ID!): Request!
    "The dataset's owner or an admin. For an approved request whose grant failed or never ran."
    retryGrant(id: ID!): Request!
    "Admins only."
    revoke(id: ID!): Request!
  }

  enum Role { requester data_owner admin }
  enum Classification { Internal Restricted }
  enum Decision { pending approved rejected }
  enum AccessState { not_started granted failed revoked }
  enum AuditAction { request approve reject grant revoke }
  enum AuditResult { started success failed }
  enum RequestAction { approve reject retryGrant revoke }

  enum LiveAccess {
    "Unity Catalog confirms that you can read the dataset."
    working
    "Granted in the last few minutes, and not working yet."
    settling
    "Granted a while ago, and still not working. Contact the dataset's owner."
    not_working
    "Unity Catalog could not be checked."
    unknown
  }

  type Me {
    id: ID!
    email: String!
    roles: [Role!]!
  }

  type Dataset {
    id: ID!
    fullName: String!
    description: String!
    classification: Classification!
    ownerEmail: String!
    "Whether you can read this dataset right now. Checked in Unity Catalog."
    hasAccess: Boolean!
  }

  type Agent {
    id: ID!
    name: String!
    description: String!
    "Whether you can read every dataset this agent needs right now. Checked in Unity Catalog."
    canUse: Boolean!
    "The datasets this agent needs that you cannot read."
    missingDatasets: [Dataset!]!
  }

  type Request {
    id: ID!
    requesterEmail: String!
    isMine: Boolean!
    datasetId: ID!
    ownerEmail: String!
    reason: String!
    createdAt: String!
    decision: Decision!
    decidedByEmail: String
    decidedAt: String
    "What the portal last did. It does not prove access: use liveAccess for that."
    recordedAccessState: AccessState!
    "Set when the last grant or revoke failed."
    accessErrorCode: String
    "Whether a grant or revoke is running. Nothing else can be done until it ends."
    inProgress: Boolean!
    "Checked in Unity Catalog, and only for your own requests recorded as granted. Otherwise null."
    liveAccess: LiveAccess
    "What you can do with this request now. The server checks again when you do it."
    allowedActions: [RequestAction!]!
  }

  "Weeks start on Monday, in UTC. A week with no requests has zeros."
  type WeekCount {
    "For example 2026-12-21."
    weekStart: String!
    pending: Int!
    approved: Int!
    rejected: Int!
  }

  type AuditEntry {
    id: ID!
    occurredAt: String!
    actorEmail: String!
    action: AuditAction!
    result: AuditResult!
    requestId: ID
    datasetId: ID
    details: String
  }

  "Pass nextCursor as 'after' to get the next page. It is null on the last page."
  type DatasetPage { items: [Dataset!]! nextCursor: ID }
  type AgentPage { items: [Agent!]! nextCursor: ID }
  type RequestPage { items: [Request!]! nextCursor: ID }
  type AuditPage { items: [AuditEntry!]! nextCursor: ID }
`);
