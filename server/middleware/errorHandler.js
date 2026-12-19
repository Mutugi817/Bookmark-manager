function notFoundHandler(req, res) {
    res.status(404).json({
        error: {
            code: 'NOT_FOUND',
            message: `Route ${req.method} ${req.originalUrl} not found`
        }
    })
}

function errorHandler(err, req, res, next) {
    if (res.headersSent) {
        return next(err);
    }

    if (err.name === 'CastError') {
        return res.status(400).json({
            error: {
                code: 'INVALID_ID',
                message: 'Invalid resource ID format'
            }
        })
    }

    if (err.name === 'ValidationError') {
        const details = Object.values(err.errors).map((e) => ({
            field: e.path,
            message: e.message
        }))

        return res.status(400).json({
            error: {
                code: 'VALIDATION_ERROR',
                message: 'Validation failed',
                details
            }
        })
    }

    const status = err.statusCode || 500;
    const code = err.code || 'INTERNAL_SERVER_ERROR';
    const message = status >= 500 && process.env.NODE_ENV === 'production' ? 'An unexpected error occured' : err.message || 'An unexpected error occured'

    return res.status(status).json({
        error: {code, message}
    })
}

export {
    notFoundError,
    errorHandler
}