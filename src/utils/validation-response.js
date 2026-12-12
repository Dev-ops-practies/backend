function sendValidationError(res, error, message = 'Validation failed') {
  return res.status(400).json({
    error: message,
    details: error.issues.map(issue => ({
      field: issue.path.join('.'),
      message: issue.message,
    })),
  });
}

module.exports = { sendValidationError };
