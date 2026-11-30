#!/usr/bin/env Rscript
# R Statistics API Server Launcher
# Starts Plumber API server on specified port

# Install/load required packages
required_packages <- c(
  "plumber",
  "jsonlite",
  "dplyr",
  "tidyr",
  "ggplot2",
  "scales",
  "base64enc",
  "forecast",
  "tseries",
  "zoo",
  "coda",
  "randomForest",
  "xgboost",
  "Matrix"
)

# Check and install missing packages
for (pkg in required_packages) {
  if (!require(pkg, character.only = TRUE, quietly = TRUE)) {
    cat(paste0("Installing package: ", pkg, "\n"))
    install.packages(pkg, repos = "https://cloud.r-project.org/", quiet = TRUE)
    library(pkg, character.only = TRUE)
  }
}

# Set working directory to script location
script_dir <- dirname(sys.frame(1)$ofile)
if (!is.null(script_dir) && script_dir != "") {
  setwd(script_dir)
} else {
  # Fallback for when running from different context
  if (file.exists("plumber.R")) {
    # Already in correct directory
  } else if (file.exists("server/r-stats-api/plumber.R")) {
    setwd("server/r-stats-api")
  }
}

# Parse command line arguments
args <- commandArgs(trailingOnly = TRUE)
port <- 8787  # Default port

if (length(args) > 0) {
  port <- as.integer(args[1])
}

# Load plumber API
cat("========================================\n")
cat("R Statistics Analysis API Server\n")
cat("========================================\n")
cat(paste0("R Version: ", R.version.string, "\n"))
cat(paste0("Port: ", port, "\n"))
cat(paste0("Working Directory: ", getwd(), "\n"))
cat("========================================\n\n")

# Source utility functions first
source("utils.R")
cat("Loaded: utils.R\n")

# Create and run plumber API
pr <- plumber::plumb("plumber.R")
cat("Loaded: plumber.R\n")

cat("\nStarting server...\n")
cat(paste0("API will be available at: http://0.0.0.0:", port, "\n"))
cat("Health check: GET /health\n")
cat("Endpoints list: GET /endpoints\n\n")

# Run the API
pr$run(
  host = "0.0.0.0",
  port = port,
  swagger = TRUE
)
