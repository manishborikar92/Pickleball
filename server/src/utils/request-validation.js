export const storeValidatedRequestData = (req, source, value) => {
  if (!req.validated || typeof req.validated !== 'object') {
    req.validated = Object.create(null);
  }

  req.validated[source] = value;
};
