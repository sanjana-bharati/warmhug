# ❤️ WarmHug – Share Warmth, Spread Hope

> **Every Hug Begins with a Little Kindness.**

An AI-powered winter donation platform connecting donors, NGOs, and volunteers to bring warmth to communities in need.

---

## 🌍 About WarmHug

Winter can be harsh for people who lack access to adequate clothing and essential winter supplies. At the same time, thousands of usable clothes remain unused in homes.

**WarmHug** aims to bridge this gap by transforming unused winter essentials into meaningful acts of kindness.

Built using AWS cloud services and AI capabilities, WarmHug connects donors, NGOs, volunteers, and sponsors through a transparent and intelligent donation ecosystem.

Our mission is simple: **Make warmth accessible to everyone, one donation at a time.**

## ✨ Key Features

### 👕 1. Smart Clothing Donation
- Donate unused winter clothing.
- Upload clothing images and provide details such as category, size, quantity, and condition.
- Track donation verification and availability.

### 🤖 2. AI-Powered Clothing Recognition
- Upload images of clothing items.
- Use AI to suggest clothing categories, colours, and descriptions.
- Allow donors to review and confirm AI-generated information.

### 🛍️ 3. Donation Marketplace
- Explore verified and available donations.
- Filter donations by category, size, and location.
- Claim suitable donations without any payment.

### 🏢 4. NGO Request Portal
- Enable NGOs to register and request winter essentials.
- Specify clothing categories, sizes, quantities, and urgency.
- Track request approval and fulfilment.

### 🎯 5. Intelligent Donation Matching
- Match available donations with NGO requirements.
- Consider location, category, size, quantity, and urgency.
- Prioritise suitable donations for communities in need.

### 🚚 6. Volunteer & Delivery Tracking
- Allow volunteers to participate in collection and distribution.
- Track donations from claiming to delivery.
- Upload delivery confirmation and proof.

### 📊 7. Impact Dashboard
- Track donations collected and distributed.
- Display fulfilled requests and volunteer contributions.
- Showcase the collective impact of the community.

### 💝 8. Sponsorship Support
- Allow sponsors to support winter kits and distribution logistics.
- Help address shortages of essential winter supplies.

---

## 🏗️ Technology Stack

| Layer | Technology |
|---|---|
| Frontend | React, TypeScript, Tailwind CSS |
| Authentication | Amazon Cognito |
| Backend | AWS Lambda, Node.js |
| API | Amazon API Gateway |
| Database | Amazon DynamoDB |
| Image Storage | Amazon S3 |
| AI Integration | Amazon Bedrock |
| Deployment | AWS Amplify |
| Infrastructure | AWS SAM / CloudFormation |

---

## ☁️ AWS Architecture

WarmHug follows a serverless-first architecture designed for scalability, reliability, and cost efficiency.

**Application Flow:**

1. Users access the application through the React frontend.
2. Amazon Cognito handles authentication.
3. Amazon API Gateway manages API requests.
4. AWS Lambda executes backend business logic.
5. Amazon DynamoDB stores application data.
6. Amazon S3 stores uploaded clothing images.
7. Amazon Bedrock powers AI-based clothing recognition.

**Architecture Overview:**

Users → React Frontend → Amazon Cognito → API Gateway → AWS Lambda

AWS Lambda connects with:
- Amazon DynamoDB – Database
- Amazon S3 – Image Storage
- Amazon Bedrock – AI Recognition

---

## 🔄 How WarmHug Works

1. **Donate:** Donors upload details and images of unused winter clothing.
2. **Recognise:** AI suggests clothing information for donor confirmation.
3. **Verify:** Administrators review and approve donations.
4. **Match:** The platform identifies suitable NGO requirements.
5. **Collect:** Volunteers coordinate collection and distribution.
6. **Deliver:** Winter essentials reach the intended recipients.
7. **Measure:** The impact dashboard reflects verified contributions.

---

## 👥 User Roles

| Role | Responsibility |
|---|---|
| Donor | Contributes unused winter essentials |
| NGO | Requests and distributes essential clothing |
| Volunteer | Coordinates collection and delivery |
| Sponsor | Supports winter kits and logistics |
| Admin | Verifies users, donations, and requests |

---

## 🔐 Security & Transparency

- Secure authentication using Amazon Cognito.
- Role-based access control.
- Server-side validation of requests and donations.
- Protected image storage using Amazon S3.
- Restricted access to sensitive recipient information.
- Transparent donation and delivery tracking.

---

## 🚀 Getting Started

### Prerequisites

- Node.js 22+
- npm
- Git
- AWS CLI v2
- AWS SAM CLI

### Installation

Clone the repository:

    git clone https://github.com/sanjana-bharati/warmhug.git

Navigate to the project directory:

    cd warmhug

Install dependencies:

    npm install

Start the development server:

    npm run dev

*Note: These commands will work once the application source files and corresponding package scripts have been added to the repository.*

### AWS Configuration

AWS credentials and services will be configured separately for backend development.

**Never commit AWS access keys, secret credentials, or sensitive environment variables to GitHub.**

---

## 🗺️ Project Roadmap

- [ ] Set up project structure and GitHub collaboration.
- [ ] Build responsive frontend and navigation.
- [ ] Implement authentication and role management.
- [ ] Develop clothing donation portal.
- [ ] Integrate Amazon S3 image uploads.
- [ ] Integrate Amazon Bedrock clothing recognition.
- [ ] Develop donation marketplace and NGO portal.
- [ ] Implement intelligent donation matching.
- [ ] Build volunteer tracking and delivery workflow.
- [ ] Develop impact dashboard.
- [ ] Deploy and test the complete application on AWS.

---

## 👩‍💻 Team WarmHug

Built with ❤️ by:

- **Sanjana Bharati** – [GitHub](https://github.com/sanjana-bharati)
- **Sudeshna Biswas** – [GitHub](https://github.com/Sudeshna-Biswas09)

---

## 🌱 Our Vision

We believe technology should do more than solve problems. It should create meaningful connections between people.

With WarmHug, every unused sweater can become someone's winter comfort, every volunteer can become a reason to smile, and every small contribution can create a lasting impact.

**Let's make this winter warmer for everyone. ❤️**

---

### WarmHug – Share Warmth, Spread Hope. ❤️
