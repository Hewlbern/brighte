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

  type Query {
    lead(id: Int!): Lead
    leads(limit: Int = 20, offset: Int = 0, serviceType: String): LeadsPage!
    serviceTypes: [ServiceType!]!
  }

  type Mutation {
    register(
      name: String!
      email: String!
      mobile: String!
      postcode: String!
      services: [String!]!
    ): Lead!
  }
`;
