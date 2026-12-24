import { buildSchema } from 'graphql';

export const schema = buildSchema(`
  type Query {
    me: Me!
    datasets(first: Int = 20, after: ID): DatasetPage!
    agents(first: Int = 20, after: ID): AgentPage!
    "Your own requests. Data owners also see requests for their datasets, and admins see all."
    requests(first: Int = 20, after: ID): RequestPage!
    "Admins only."
    auditLog(first: Int = 20, after: ID): AuditPage!
  }

  enum Role { requester data_owner admin }
  enum Classification { Internal Restricted }
  enum Decision { pending approved rejected }
  enum AccessState { not_started granted failed revoked }
  enum AuditAction { request approve reject grant revoke }
  enum AuditResult { success failed }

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
    datasetId: ID!
    reason: String!
    createdAt: String!
    decision: Decision!
    decidedByEmail: String
    decidedAt: String
    "What the portal last did. It does not prove access: use Dataset.hasAccess for that."
    recordedAccessState: AccessState!
    "Set when the last grant or revoke failed."
    accessErrorCode: String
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
