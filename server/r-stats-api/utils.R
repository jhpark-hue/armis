# R Statistics API Utility Functions

# Null-coalescing operator (like Python's or, JavaScript's ??)
`%||%` <- function(x, y) {
  if (is.null(x) || length(x) == 0) y else x
}

# Safe data frame conversion from JSON
json_to_dataframe <- function(data) {
  if (is.data.frame(data)) {
    return(data)
  }
  
  if (is.list(data)) {
    # Handle array of objects format
    if (length(data) > 0 && is.list(data[[1]])) {
      tryCatch({
        df <- do.call(rbind, lapply(data, as.data.frame, stringsAsFactors = FALSE))
        return(df)
      }, error = function(e) {
        # Try alternative conversion
        df <- as.data.frame(do.call(rbind, data))
        return(df)
      })
    }
    # Handle object of arrays format (column-major)
    return(as.data.frame(data, stringsAsFactors = FALSE))
  }
  
  stop("Cannot convert data to data frame")
}

# Detect numeric columns
get_numeric_columns <- function(df) {
  sapply(df, is.numeric)
}

# Detect categorical columns
get_categorical_columns <- function(df) {
  sapply(df, function(x) is.factor(x) || is.character(x))
}

# Safe column access
safe_column <- function(df, col_name, default = NULL) {
  if (col_name %in% names(df)) {
    return(df[[col_name]])
  }
  if (!is.null(default)) {
    return(default)
  }
  stop(paste("Column not found:", col_name))
}

# Validate required columns exist
validate_columns <- function(df, required_cols) {
  missing <- setdiff(required_cols, names(df))
  if (length(missing) > 0) {
    stop(paste("Missing required columns:", paste(missing, collapse = ", ")))
  }
  TRUE
}

# Create summary statistics
create_summary <- function(x) {
  if (is.numeric(x)) {
    list(
      mean = mean(x, na.rm = TRUE),
      median = median(x, na.rm = TRUE),
      sd = sd(x, na.rm = TRUE),
      min = min(x, na.rm = TRUE),
      max = max(x, na.rm = TRUE),
      q25 = quantile(x, 0.25, na.rm = TRUE)[[1]],
      q75 = quantile(x, 0.75, na.rm = TRUE)[[1]],
      n = sum(!is.na(x)),
      missing = sum(is.na(x))
    )
  } else {
    counts <- table(x, useNA = "ifany")
    list(
      n_unique = length(unique(x)),
      mode = names(counts)[which.max(counts)],
      counts = as.list(counts),
      missing = sum(is.na(x))
    )
  }
}

# Calculate performance metrics for classification
calc_classification_metrics <- function(actual, predicted) {
  confusion <- table(Actual = actual, Predicted = predicted)
  
  # Convert to matrix for calculations
  cm <- as.matrix(confusion)
  
  n <- sum(cm)
  diag_sum <- sum(diag(cm))
  
  accuracy <- diag_sum / n
  
  # For binary classification
  if (nrow(cm) == 2 && ncol(cm) == 2) {
    tp <- cm[2, 2]
    tn <- cm[1, 1]
    fp <- cm[1, 2]
    fn <- cm[2, 1]
    
    precision <- if ((tp + fp) > 0) tp / (tp + fp) else 0
    recall <- if ((tp + fn) > 0) tp / (tp + fn) else 0
    f1 <- if ((precision + recall) > 0) 2 * precision * recall / (precision + recall) else 0
    specificity <- if ((tn + fp) > 0) tn / (tn + fp) else 0
    
    return(list(
      accuracy = accuracy,
      precision = precision,
      recall = recall,
      f1_score = f1,
      specificity = specificity,
      confusion_matrix = as.list(as.data.frame(confusion))
    ))
  }
  
  # For multiclass
  list(
    accuracy = accuracy,
    confusion_matrix = as.list(as.data.frame(confusion))
  )
}

# Calculate performance metrics for regression
calc_regression_metrics <- function(actual, predicted) {
  residuals <- actual - predicted
  
  mse <- mean(residuals^2, na.rm = TRUE)
  rmse <- sqrt(mse)
  mae <- mean(abs(residuals), na.rm = TRUE)
  
  ss_res <- sum(residuals^2, na.rm = TRUE)
  ss_tot <- sum((actual - mean(actual, na.rm = TRUE))^2, na.rm = TRUE)
  r_squared <- if (ss_tot > 0) 1 - (ss_res / ss_tot) else 0
  
  n <- length(actual)
  p <- 1  # Number of predictors (simplified)
  adj_r_squared <- if (n > p + 1) 1 - (1 - r_squared) * (n - 1) / (n - p - 1) else r_squared
  
  list(
    mse = mse,
    rmse = rmse,
    mae = mae,
    r_squared = r_squared,
    adjusted_r_squared = adj_r_squared,
    n_observations = n
  )
}

# Train/test split
train_test_split <- function(df, test_size = 0.2, seed = 42) {
  set.seed(seed)
  n <- nrow(df)
  test_idx <- sample(1:n, size = round(n * test_size))
  train_idx <- setdiff(1:n, test_idx)
  
  list(
    train = df[train_idx, , drop = FALSE],
    test = df[test_idx, , drop = FALSE],
    train_idx = train_idx,
    test_idx = test_idx
  )
}

# Encode categorical variables
encode_categorical <- function(df, columns = NULL) {
  if (is.null(columns)) {
    columns <- names(df)[sapply(df, function(x) is.character(x) || is.factor(x))]
  }
  
  for (col in columns) {
    if (col %in% names(df)) {
      df[[col]] <- as.numeric(as.factor(df[[col]]))
    }
  }
  
  df
}

# Standardize numeric variables
standardize <- function(df, columns = NULL) {
  if (is.null(columns)) {
    columns <- names(df)[sapply(df, is.numeric)]
  }
  
  params <- list()
  
  for (col in columns) {
    if (col %in% names(df)) {
      mean_val <- mean(df[[col]], na.rm = TRUE)
      sd_val <- sd(df[[col]], na.rm = TRUE)
      
      if (sd_val > 0) {
        df[[col]] <- (df[[col]] - mean_val) / sd_val
        params[[col]] <- list(mean = mean_val, sd = sd_val)
      }
    }
  }
  
  list(data = df, params = params)
}

# Log message with timestamp
log_message <- function(message, level = "INFO") {
  timestamp <- format(Sys.time(), "%Y-%m-%d %H:%M:%S")
  cat(sprintf("[%s] [%s] %s\n", timestamp, level, message))
}

# Handle missing values
handle_missing <- function(df, method = "drop", fill_value = NULL) {
  if (method == "drop") {
    return(na.omit(df))
  }
  
  if (method == "mean") {
    for (col in names(df)) {
      if (is.numeric(df[[col]])) {
        df[[col]][is.na(df[[col]])] <- mean(df[[col]], na.rm = TRUE)
      }
    }
  } else if (method == "median") {
    for (col in names(df)) {
      if (is.numeric(df[[col]])) {
        df[[col]][is.na(df[[col]])] <- median(df[[col]], na.rm = TRUE)
      }
    }
  } else if (method == "fill" && !is.null(fill_value)) {
    df[is.na(df)] <- fill_value
  }
  
  df
}

# Convert R object to JSON-safe format
to_json_safe <- function(obj) {
  if (is.data.frame(obj)) {
    return(as.list(obj))
  }
  if (is.matrix(obj)) {
    return(as.list(as.data.frame(obj)))
  }
  if (is.vector(obj) && !is.list(obj)) {
    return(as.list(obj))
  }
  obj
}
