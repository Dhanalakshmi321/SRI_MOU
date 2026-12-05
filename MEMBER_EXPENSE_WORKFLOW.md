# MEMBER EXPENSE APPROVAL WORKFLOW - Implementation Guide

## 🎯 Overview

A complete expense submission and approval workflow has been implemented allowing:
- **Members** to submit expenses for approval
- **Admin** to review, approve, reject, or request corrections
- **Members** to resubmit corrected expenses
- Full audit trail with approval dates and reasons

---

## 👥 New User Roles

### 1. **Member** Role
- Can submit expenses with proof (receipts/vouchers)
- Track submission status
- Resubmit expenses marked for correction
- Cannot approve or reject expenses

### 2. **Admin** Role (Enhanced)
- Review pending expense submissions
- Three action options:
  - ✅ **Approve** - Accept the expense
  - ❌ **Reject** - Reject with reason
  - 🔧 **Request Correction** - Ask member to fix issues
- View all approved/rejected history

### 3. Other Existing Roles
- **Teacher**: Can view but not submit/approve expenses
- **Viewer**: Read-only access

---

## 📊 Database Changes

### New Fields in `expenses` Table

| Field | Type | Purpose |
|-------|------|---------|
| `submitted_by` | INTEGER FK | User ID who submitted (member) |
| `status` | TEXT | pending / approved / rejected / needs_correction |
| `approved_by` | TEXT | Admin name who reviewed |
| `approved_date` | TEXT | Date of approval/rejection |
| `rejection_reason` | TEXT | Why expense was rejected |
| `correction_notes` | TEXT | Specific changes needed |
| `updated_at` | TEXT | Last update timestamp |

### New Status Values
```
pending              → Waiting for admin review
approved             → Accepted and recorded
rejected             → Rejected with reason
needs_correction     → Member must fix and resubmit
```

---

## 🔐 Middleware Changes

### New Middleware Functions

```javascript
ensureMember()           // Requires member role
ensureMemberOrAdmin()    // Requires member OR admin role
```

### Updated Imports
```javascript
const { ensureAuthenticated, ensureAdmin, ensureMemberOrAdmin } = require('../middleware/auth');
```

---

## 🛣️ New Routes

### For Members

| Route | Method | Purpose |
|-------|--------|---------|
| `/finance/submit-expense` | GET | Form to submit new expense |
| `/finance/submit-expense` | POST | Submit expense for approval |
| `/finance/my-submissions` | GET | View own submitted expenses |
| `/finance/expense/:id/resubmit` | POST | Resubmit after correction request |

### For Admin

| Route | Method | Purpose |
|-------|--------|---------|
| `/finance/my-submissions` | GET | Show pending approvals (admin view) |
| `/finance/expense/:id/approve-view` | GET | Detailed review form |
| `/finance/expense/:id/approve` | POST | Approve expense |
| `/finance/expense/:id/reject` | POST | Reject expense with reason |
| `/finance/expense/:id/request-correction` | POST | Request member to fix |

---

## 📝 New Views (EJS Files)

### 1. `views/finance/submit-expense.ejs`
- Member expense submission form
- File upload for voucher/receipt
- Instructions and tips
- Form validation

**Features:**
- Kendra selection
- Category dropdown
- Amount validation
- Date field
- Receipt/voucher upload
- Description textarea

---

### 2. `views/finance/my-submissions.ejs`
- Member's expense history
- Status summary cards
- List of all submitted expenses
- View details modal
- Resubmit form (for needs_correction status)

**Status Cards:**
- Pending Review (yellow)
- Needs Correction (blue)
- Approved (green)
- Rejected (red)

---

### 3. `views/finance/approval-pending.ejs`
- Admin dashboard for pending approvals
- Status summary
- Table of pending expenses
- Quick access to review form

---

### 4. `views/finance/approve-expense.ejs`
- Admin expense review form
- Full expense details
- Voucher image preview
- Three action buttons:
  1. **Approve Expense** (green button)
  2. **Request Corrections** (blue button)
  3. **Reject Expense** (red button)

---

## 🧪 Test Data & Credentials

### Sample Users (Created in Database)

```
Admin
├─ Username: admin
├─ Password: admin123
└─ Role: admin

Member (NEW)
├─ Username: santosh
├─ Password: santosh@123
└─ Role: member

Viewer (NEW)
├─ Username: viewer.user
├─ Password: viewer123
└─ Role: viewer
```

### Teacher Login Credentials

Each teacher account uses the listed name followed by `@123` as its password. Usernames are lowercase; repeated names include the village to keep them unique.

| Name | Village | Username | Password |
|---|---|---|---|
| Sudharani | Kolliwad | `sudharani` | `Sudharani@123` |
| Renuka | Valmiki Station | `renuka` | `Renuka@123` |
| Kasturi | Yadgir Station | `kasturi` | `Kasturi@123` |
| Pushpa | Mudnar | `pushpa` | `Pushpa@123` |
| Anu | K. Hosalli | `anu` | `Anu@123` |
| Sunandamma | Ramasamudra | `sunandamma` | `Sunandamma@123` |
| Akka Mahadevi | Yadalli | `akka.mahadevi` | `Akka Mahadevi@123` |
| Bhagyashree | Mundargi | `bhagyashree.mundargi` | `Bhagyashree@123` |
| Kashyamma | Keshapura | `kashyamma` | `Kashyamma@123` |
| Gangamma | Koylur | `gangamma` | `Gangamma@123` |
| Jyoti | Mailapur | `jyoti` | `Jyoti@123` |
| Bhumika | Arikere | `bhumika` | `Bhumika@123` |
| Ningamma | Belagera | `ningamma` | `Ningamma@123` |
| Vishalakshi | Unsungi Nagar | `vishalakshi` | `Vishalakshi@123` |
| Ganga | Balas | `ganga` | `Ganga@123` |
| Pavitra | Sadab | `pavitra.sadab` | `Pavitra@123` |
| Lakshmi | Isaqur | `lakshmi` | `Lakshmi@123` |
| Gurudevi | Hagaratagi | `gurudevi` | `Gurudevi@123` |
| Vidyavathi | Kamanatagi | `vidyavathi` | `Vidyavathi@123` |
| Annapurna | Banahatti | `annapurna` | `Annapurna@123` |
| Basamma | Gundalgarh | `basamma` | `Basamma@123` |
| Sujata | Srinivaspur | `sujata` | `Sujata@123` |
| Bhavani | Yampad | `bhavani` | `Bhavani@123` |
| Pavitra | Tatalgera | `pavitra.tatalgera` | `Pavitra@123` |
| Sharada Devi | Ilhari | `sharada.devi` | `Sharada Devi@123` |
| Ankita | Nasalwai | `ankita` | `Ankita@123` |
| Shweta | Surpur Nagar | `shweta` | `Shweta@123` |
| Ramo | Parasanalli | `ramo` | `Ramo@123` |
| Rayappa | Parsanalli | `rayappa` | `Rayappa@123` |
| Bhudevi | Guttepet | `bhudevi` | `Bhudevi@123` |
| Bhagyashree | Gurusangi | `bhagyashree.gurusangi` | `Bhagyashree@123` |
| Sujatha | Naikal | `sujatha` | `Sujatha@123` |
| Marappa | Bevanalli | `marappa` | `Marappa@123` |

coordinator
├─ Username: Jilla_Sayojak
├─ Password: Jilla_Sayojak@123
└─ Role: viewer
---

## 🎨 Navigation Changes

### Finance Dropdown Menu

**For Members:**
```
Finance
├─ All Expenses
├─ Submit New Expense (NEW)
├─ My Submissions (NEW)
├─ Salary Payments
└─ Summary
```

**For Admin:**
```
Finance
├─ All Expenses
├─ Pending Approvals (NEW)
├─ Add Expense
├─ Salary Payments
└─ Summary
```

---

## 📋 Workflow Steps

### 1. Member Submits Expense

```
1. Navigate to Finance → Submit New Expense
2. Fill form:
   - Kendra
   - Category
   - Description
   - Amount
   - Date
   - Upload receipt/voucher
3. Click "Submit for Approval"
4. Status: PENDING → Waiting for admin review
```

### 2. Admin Reviews Expense

```
1. Navigate to Finance → Pending Approvals (admin only)
2. Click "Review" button on expense
3. View full details + receipt image
4. Choose action:
   ✅ Approve → Status: APPROVED
   ❌ Reject → Provide reason
   🔧 Correction → Provide specific notes
```

### 3. Member Receives Feedback

**If Approved:**
- Status shows: ✅ APPROVED
- Expense is recorded

**If Rejected:**
- Status shows: ❌ REJECTED
- Reason displayed to member
- Member can resubmit with new details

**If Correction Needed:**
- Status shows: 🔧 NEEDS CORRECTION
- Notes explain what to fix
- "Resubmit" button appears
- Member can upload updated receipt and modify details

### 4. Member Resubmits (if needed)

```
1. View "My Submissions"
2. Find expense with "Needs Correction" status
3. Click "Resubmit" button
4. Update:
   - Description (optional)
   - Amount (if needed)
   - New receipt image (optional)
5. Status resets to: PENDING
6. Admin reviews again
```

---

## 🔄 Status Flow Diagram

```
┌─────────────────────────────────────────────────────────┐
│                   MEMBER SUBMITS                        │
│                   ↓                                      │
│              Status: PENDING                            │
│           (Waiting for admin review)                    │
│                   ↓                                      │
│  ┌────────────────┬─────────────────┬──────────────┐   │
│  │                │                 │              │   │
│  ↓                ↓                 ↓              ↓   │
│APPROVE        NEEDS_CORRECTION   REJECT          ...  │
│  ↓                ↓                 ↓              ↓   │
│Status:         Status:           Status:         ...  │
│APPROVED        NEEDS_             REJECTED        ...  │
│(Recorded)      CORRECTION         (Ended)         ...  │
│  ↓            (Member can          ↓              ↓   │
│DONE          resubmit)         DONE or RESUBMIT   ...  │
│                 ↓                                       │
│            Member updates                              │
│            & resubmits                                 │
│            (back to PENDING)                           │
└─────────────────────────────────────────────────────────┘
```

---

## ✨ Key Features

### Member Benefits
✅ Easy submission with photo proof
✅ Real-time status tracking
✅ Clear feedback on rejections
✅ Ability to fix and resubmit
✅ Complete history of submissions

### Admin Benefits
✅ Clear review interface
✅ Image preview for verification
✅ Detailed audit trail
✅ Flexible actions (approve/reject/correct)
✅ Track all decisions with dates

### Organizational Benefits
✅ Formal approval process
✅ Financial accountability
✅ Proof of receipt (image storage)
✅ Complete audit trail
✅ Easy to identify issues before approval

---

## 🚀 Setup Instructions

### Step 1: Database Reset
```bash
# Delete existing database (if needed)
rm database/sri_mourya.db

# Run setup to create new database with new schema
node database/setup.js
```

### Step 2: Restart Server
```bash
npm start
```

### Step 3: Test Workflow

**As Member (santosh):**
1. Login with credentials
2. Go to Finance → Submit New Expense
3. Fill in test expense details
4. Upload a sample image
5. Submit
6. Check "My Submissions" for status

**As Admin (admin):**
1. Login as admin
2. Go to Finance → Pending Approvals
3. See member's submission
4. Click "Review"
5. Try each action: Approve / Reject / Request Correction

---

## 📱 Views Summary

### File Locations
```
views/finance/
├─ submit-expense.ejs          (Member: Submit form)
├─ my-submissions.ejs          (Member: Track status)
├─ approval-pending.ejs        (Admin: Dashboard)
└─ approve-expense.ejs         (Admin: Review form)
```

### View Responsibilities
| View | For | Purpose |
|------|-----|---------|
| submit-expense.ejs | Members | Submit new expense |
| my-submissions.ejs | Members | Track submissions |
| approval-pending.ejs | Admin | See pending queue |
| approve-expense.ejs | Admin | Review & decide |

---

## 🛡️ Security Features

### Access Control
- Members can only view own submissions
- Admins can review all submissions
- Other roles restricted from submission feature

### Audit Trail
- All actions logged with dates
- Admin name recorded for approvals
- Reasons documented for rejections
- Updated timestamps on all changes

### File Upload Security
- Maximum 5MB file size
- Image format validation
- Secure filename generation
- Files stored in `/uploads/vouchers/`

---

## 🎓 Troubleshooting

### "Expense not found" error
- **Cause**: Expense ID doesn't exist or was deleted
- **Solution**: Go back and refresh the list

### File upload fails
- **Cause**: File too large (>5MB) or wrong format
- **Solution**: Use JPG/PNG/PDF under 5MB

### Member can't see Submit button
- **Cause**: User role is not "member"
- **Solution**: Contact admin to change user role

### Admin doesn't see pending approvals
- **Cause**: No pending expenses exist
- **Solution**: Member needs to submit an expense first

---

## 🔍 Verification Checklist

- [ ] Database has new fields (status, submitted_by, etc.)
- [ ] User roles include "member"
- [ ] Member can access /finance/submit-expense
- [ ] Admin can access /finance/my-submissions (approval view)
- [ ] File upload works for voucher images
- [ ] Status tracking shows in My Submissions
- [ ] Admin can approve/reject/request correction
- [ ] Member receives notifications in correct status
- [ ] Resubmit works for needs_correction status
- [ ] Navigation dropdown shows correct menu items

---

## 📞 Support

For issues with:
- **Member submission**: Check file size and format
- **Admin approval**: Ensure admin role is set
- **Status tracking**: Clear browser cache and refresh
- **Database**: Run `node database/setup.js` again (WARNING: Deletes data)

---

## 📋 Notes

1. **Database Migration**: First run deletes existing database - backup important data first
2. **Seed Credentials**: Default test users created automatically
3. **Image Storage**: Vouchers stored in `/public/uploads/vouchers/`
4. **Status Colors**: Yellow=pending, Green=approved, Red=rejected, Blue=needs correction
5. **Bootstrap Modals**: Details and resubmit use Bootstrap modals with responsive design

---

**Last Updated**: 2026-11-30
**Version**: 1.0.0
**Status**: Production Ready
