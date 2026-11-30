/* ============================================
   SRI MOURYA RURAL EDUCATION TRUST
   Application JavaScript
   ============================================ */

document.addEventListener('DOMContentLoaded', function() {

  // -----------------------------------------
  // Auto-dismiss flash messages after 5 seconds
  // -----------------------------------------
  const alerts = document.querySelectorAll('.alert-dismissible');
  alerts.forEach(function(alert) {
    setTimeout(function() {
      var bsAlert = new bootstrap.Alert(alert);
      bsAlert.close();
    }, 5000);
  });

  // -----------------------------------------
  // Confirm delete actions
  // -----------------------------------------
  document.querySelectorAll('[data-confirm]').forEach(function(el) {
    el.addEventListener('click', function(e) {
      if (!confirm(this.dataset.confirm || 'Are you sure?')) {
        e.preventDefault();
      }
    });
  });

  // -----------------------------------------
  // Photo preview before upload
  // -----------------------------------------
  var photoInput = document.getElementById('photoInput');
  var previewArea = document.getElementById('photoPreview');
  if (photoInput && previewArea) {
    photoInput.addEventListener('change', function() {
      previewArea.innerHTML = '';
      Array.from(this.files).forEach(function(file) {
        if (file.type.startsWith('image/')) {
          var reader = new FileReader();
          reader.onload = function(e) {
            var div = document.createElement('div');
            div.className = 'col-3 mb-2';
            div.innerHTML = '<img src="' + e.target.result + '" class="img-thumbnail" style="height:100px;object-fit:cover;width:100%">';
            previewArea.appendChild(div);
          };
          reader.readAsDataURL(file);
        }
      });
    });
  }

  // -----------------------------------------
  // Toggle kendra dropdown based on report type
  // -----------------------------------------
  var reportType = document.getElementById('reportType');
  var kendraGroup = document.getElementById('kendraGroup');
  if (reportType && kendraGroup) {
    reportType.addEventListener('change', function() {
      kendraGroup.style.display = this.value === 'kendra' ? 'block' : 'none';
    });
    // Trigger on initial load
    if (reportType.value !== 'kendra') {
      kendraGroup.style.display = 'none';
    }
  }

  // -----------------------------------------
  // Toggle kendra assignment based on role (register page)
  // -----------------------------------------
  var roleSelect = document.getElementById('roleSelect');
  var kendraAssignment = document.getElementById('kendraAssignment');
  if (roleSelect && kendraAssignment) {
    roleSelect.addEventListener('change', function() {
      kendraAssignment.style.display = this.value === 'teacher' ? 'block' : 'none';
    });
    if (roleSelect.value !== 'teacher') {
      kendraAssignment.style.display = 'none';
    }
  }

  // -----------------------------------------
  // Format currency inputs on blur
  // -----------------------------------------
  document.querySelectorAll('.currency-input').forEach(function(input) {
    input.addEventListener('blur', function() {
      var val = parseFloat(this.value);
      if (!isNaN(val)) {
        this.value = val.toFixed(2);
      }
    });
  });

  // -----------------------------------------
  // Initialize Bootstrap tooltips
  // -----------------------------------------
  var tooltipTriggerList = document.querySelectorAll('[data-bs-toggle="tooltip"]');
  tooltipTriggerList.forEach(function(el) {
    new bootstrap.Tooltip(el);
  });

  // -----------------------------------------
  // Report form submission - construct URL
  // -----------------------------------------
  var reportForm = document.getElementById('reportForm');
  if (reportForm) {
    reportForm.addEventListener('submit', function(e) {
      e.preventDefault();

      var type = document.getElementById('reportType').value;
      var month = document.getElementById('reportMonth').value;
      var year = document.getElementById('reportYear').value;
      var kendraEl = document.getElementById('reportKendra');
      var kendraId = kendraEl ? kendraEl.value : '';

      if (!type) {
        alert('Please select a report type.');
        return;
      }

      var url = '/reports/generate?type=' + encodeURIComponent(type)
              + '&month=' + encodeURIComponent(month)
              + '&year=' + encodeURIComponent(year);

      if (type === 'kendra' && kendraId) {
        url += '&kendra_id=' + encodeURIComponent(kendraId);
      } else if (type === 'kendra' && !kendraId) {
        alert('Please select a kendra for the Kendra Monthly Report.');
        return;
      }

      window.open(url, '_blank');
    });
  }

  // -----------------------------------------
  // Bulk performance - auto-calculate percentage
  // -----------------------------------------
  document.querySelectorAll('.score-input, .max-score-input').forEach(function(input) {
    input.addEventListener('input', function() {
      var row = this.closest('tr') || this.closest('.student-card');
      if (row) {
        var scoreEl = row.querySelector('.score-input');
        var maxEl = row.querySelector('.max-score-input');
        var pctEl = row.querySelector('.percentage-display');

        var score = parseFloat(scoreEl ? scoreEl.value : 0);
        var max = parseFloat(maxEl ? maxEl.value : 100);

        if (pctEl && max > 0) {
          var pct = ((score / max) * 100).toFixed(1);
          pctEl.textContent = pct + '%';

          // Color code the percentage
          var badgeClass = 'percentage-display badge ';
          if (pct >= 90) {
            badgeClass += 'bg-success';
          } else if (pct >= 75) {
            badgeClass += 'bg-primary';
          } else if (pct >= 60) {
            badgeClass += 'bg-warning text-dark';
          } else if (pct >= 40) {
            badgeClass += 'bg-secondary';
          } else {
            badgeClass += 'bg-danger';
          }
          pctEl.className = badgeClass;
        }
      }
    });
  });

  // -----------------------------------------
  // Auto-select current month in dropdowns
  // -----------------------------------------
  var reportMonth = document.getElementById('reportMonth');
  if (reportMonth && !reportMonth.dataset.noAutoSelect) {
    var currentMonth = new Date().getMonth() + 1;
    reportMonth.value = currentMonth.toString();
  }

});

// =============================================
// Utility Functions
// =============================================

/**
 * Format number as Indian currency (INR)
 * @param {number|string} amount
 * @returns {string}
 */
function formatCurrency(amount) {
  return '₹' + parseFloat(amount).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

/**
 * Format a date string into a readable format
 * @param {string} dateStr
 * @returns {string}
 */
function formatDate(dateStr) {
  var d = new Date(dateStr);
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });
}

/**
 * Get grade letter from percentage
 * @param {number} pct
 * @returns {string}
 */
function getGrade(pct) {
  if (pct >= 90) return 'A';
  if (pct >= 75) return 'B';
  if (pct >= 60) return 'C';
  if (pct >= 40) return 'D';
  return 'F';
}
