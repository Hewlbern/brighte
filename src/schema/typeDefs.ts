export const typeDefs = `#graphql
  type Lead {
    id: Int!
    name: String!
    email: String!
    mobile: String!
    postcode: String!
    services: [ServiceInterest!]!
    createdAt: String!
    updatedAt: String!
  }

  type ServiceInterest {
    key: String!
    createdAt: String!
  }

  type ServiceHistoryEntry {
    id: Int!
    serviceTypeKey: String!
    action: String!
    createdAt: String!
  }

  type ServiceType {
    key: String!
    label: String!
  }

  type LeadsPage {
    items: [Lead!]!
    total: Int!
    limit: Int!
    offset: Int!
  }

  type LeadEdge {
    node: Lead!
    cursor: String!
  }

  type PageInfo {
    hasNextPage: Boolean!
    hasPreviousPage: Boolean!
    startCursor: String
    endCursor: String
  }

  type LeadsConnection {
    edges: [LeadEdge!]!
    pageInfo: PageInfo!
    totalCount: Int!
  }

  type Query {
    lead(id: Int!): Lead
    leads(limit: Int = 20, offset: Int = 0, serviceType: String): LeadsPage!
    leadsConnection(first: Int = 20, after: String, before: String, serviceType: String): LeadsConnection!
    serviceTypes: [ServiceType!]!
    serviceHistory(leadId: Int!): [ServiceHistoryEntry!]!
  }

  type Mutation {
    register(
      name: String!
      email: String!
      mobile: String!
      postcode: String!
      services: [String!]!
    ): Lead!

    updateServices(leadId: Int!, services: [String!]!): Lead!
  }
`;
