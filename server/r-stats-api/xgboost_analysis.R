# XGBoost Analysis Module for R Statistics API
# Supports: Classification, Regression, Feature Importance, Cross-Validation

library(xgboost)
library(Matrix)

# Perform XGBoost Analysis
perform_xgboost <- function(data, target, predictors = NULL,
                            task = "classification",
                            nrounds = 100, max_depth = 6,
                            eta = 0.3, early_stopping = 10,
                            test_split = 0.2, seed = 42) {
  set.seed(seed)
  
  df <- json_to_dataframe(data)
  
  if (!target %in% names(df)) {
    stop(paste("Target variable", target, "not found"))
  }
  
  # Select predictors
  if (is.null(predictors) || length(predictors) == 0) {
    predictors <- setdiff(names(df), target)
  }
  
  predictors <- intersect(predictors, names(df))
  
  if (length(predictors) == 0) {
    stop("No valid predictor columns found")
  }
  
  # Prepare data
  model_data <- df[, c(target, predictors), drop = FALSE]
  model_data <- na.omit(model_data)
  
  if (nrow(model_data) < 20) {
    stop("Insufficient data for XGBoost (minimum 20 observations)")
  }
  
  # Encode categorical variables and prepare feature matrix
  X <- prepare_xgb_features(model_data[, predictors, drop = FALSE])
  feature_names <- colnames(X)
  
  # Prepare target
  y <- model_data[[target]]
  
  if (task == "classification") {
    if (is.character(y) || is.factor(y)) {
      y <- as.factor(y)
      labels <- levels(y)
      y <- as.numeric(y) - 1  # XGBoost expects 0-indexed labels
      n_classes <- length(labels)
    } else {
      labels <- sort(unique(y))
      n_classes <- length(labels)
      y <- match(y, labels) - 1
    }
    
    if (n_classes < 2) {
      stop("Classification requires at least 2 classes")
    }
    
    objective <- if (n_classes == 2) "binary:logistic" else "multi:softprob"
  } else {
    y <- as.numeric(y)
    objective <- "reg:squarederror"
    n_classes <- NULL
    labels <- NULL
  }
  
  # Train/test split
  n <- nrow(X)
  test_idx <- sample(1:n, size = round(n * test_split))
  train_idx <- setdiff(1:n, test_idx)
  
  X_train <- X[train_idx, , drop = FALSE]
  X_test <- X[test_idx, , drop = FALSE]
  y_train <- y[train_idx]
  y_test <- y[test_idx]
  
  # Create DMatrix
  dtrain <- xgb.DMatrix(data = as.matrix(X_train), label = y_train)
  dtest <- xgb.DMatrix(data = as.matrix(X_test), label = y_test)
  
  # Set parameters
  params <- list(
    objective = objective,
    max_depth = max_depth,
    eta = eta,
    subsample = 0.8,
    colsample_bytree = 0.8,
    eval_metric = if (task == "classification") {
      if (n_classes == 2) "auc" else "mlogloss"
    } else {
      "rmse"
    }
  )
  
  if (task == "classification" && n_classes > 2) {
    params$num_class <- n_classes
  }
  
  # Train with early stopping
  watchlist <- list(train = dtrain, test = dtest)
  
  xgb_model <- xgb.train(
    params = params,
    data = dtrain,
    nrounds = nrounds,
    watchlist = watchlist,
    early_stopping_rounds = early_stopping,
    verbose = 0
  )
  
  # Get best iteration
  best_iteration <- xgb_model$best_iteration
  if (is.null(best_iteration)) best_iteration <- nrounds
  
  # Predictions
  train_pred_raw <- predict(xgb_model, dtrain)
  test_pred_raw <- predict(xgb_model, dtest)
  
  if (task == "classification") {
    if (n_classes == 2) {
      train_pred <- as.numeric(train_pred_raw > 0.5)
      test_pred <- as.numeric(test_pred_raw > 0.5)
      train_prob <- train_pred_raw
      test_prob <- test_pred_raw
    } else {
      train_pred_matrix <- matrix(train_pred_raw, ncol = n_classes, byrow = TRUE)
      test_pred_matrix <- matrix(test_pred_raw, ncol = n_classes, byrow = TRUE)
      train_pred <- apply(train_pred_matrix, 1, which.max) - 1
      test_pred <- apply(test_pred_matrix, 1, which.max) - 1
      train_prob <- NULL
      test_prob <- NULL
    }
    
    # Metrics
    train_metrics <- list(
      accuracy = mean(train_pred == y_train),
      n_correct = sum(train_pred == y_train),
      n_total = length(y_train)
    )
    
    test_metrics <- list(
      accuracy = mean(test_pred == y_test),
      n_correct = sum(test_pred == y_test),
      n_total = length(y_test)
    )
    
    if (n_classes == 2) {
      # Add AUC for binary classification
      train_metrics$auc <- calc_auc(y_train, train_prob)
      test_metrics$auc <- calc_auc(y_test, test_prob)
    }
    
    # Confusion matrix
    train_cm <- table(Actual = y_train, Predicted = train_pred)
    test_cm <- table(Actual = y_test, Predicted = test_pred)
    
    train_metrics$confusion_matrix <- as.list(as.data.frame(train_cm))
    test_metrics$confusion_matrix <- as.list(as.data.frame(test_cm))
    
  } else {
    train_metrics <- calc_regression_metrics(y_train, train_pred_raw)
    test_metrics <- calc_regression_metrics(y_test, test_pred_raw)
  }
  
  # Feature importance
  importance <- xgb.importance(feature_names = feature_names, model = xgb_model)
  
  importance_list <- lapply(1:nrow(importance), function(i) {
    list(
      rank = i,
      feature = importance$Feature[i],
      gain = importance$Gain[i],
      cover = importance$Cover[i],
      frequency = importance$Frequency[i]
    )
  })
  
  # Training history
  eval_log <- xgb_model$evaluation_log
  train_history <- if (!is.null(eval_log)) {
    list(
      train = as.list(eval_log[[2]]),
      test = as.list(eval_log[[3]])
    )
  } else NULL
  
  result <- list(
    task = task,
    best_iteration = best_iteration,
    total_rounds = nrounds,
    parameters = list(
      max_depth = max_depth,
      eta = eta,
      objective = objective
    ),
    train_metrics = train_metrics,
    test_metrics = test_metrics,
    feature_importance = importance_list,
    training_history = train_history,
    model_summary = list(
      n_train = length(y_train),
      n_test = length(y_test),
      n_features = length(feature_names),
      feature_names = feature_names
    )
  )
  
  if (task == "classification") {
    result$n_classes <- n_classes
    result$class_labels <- labels
  }
  
  result
}

# Prepare features for XGBoost (handle categorical encoding)
prepare_xgb_features <- function(df) {
  result <- data.frame(row.names = 1:nrow(df))
  
  for (col in names(df)) {
    x <- df[[col]]
    
    if (is.numeric(x)) {
      result[[col]] <- x
    } else if (is.factor(x) || is.character(x)) {
      # One-hot encoding
      x <- as.factor(x)
      levels_x <- levels(x)
      
      if (length(levels_x) == 2) {
        # Binary: single column
        result[[col]] <- as.numeric(x) - 1
      } else {
        # Multi-level: one-hot
        for (lev in levels_x[-1]) {  # Skip first level (reference)
          result[[paste0(col, "_", lev)]] <- as.numeric(x == lev)
        }
      }
    }
  }
  
  as.matrix(result)
}

# Calculate AUC
calc_auc <- function(actual, predicted) {
  if (length(unique(actual)) != 2) return(NA)
  
  n_pos <- sum(actual == 1)
  n_neg <- sum(actual == 0)
  
  if (n_pos == 0 || n_neg == 0) return(NA)
  
  # Rank-based AUC calculation
  ranks <- rank(predicted)
  auc <- (sum(ranks[actual == 1]) - n_pos * (n_pos + 1) / 2) / (n_pos * n_neg)
  
  auc
}

# XGBoost Cross-Validation
xgboost_cv <- function(data, target, predictors = NULL,
                       task = "classification",
                       nrounds = 100, max_depth = 6,
                       eta = 0.3, nfold = 5, seed = 42) {
  set.seed(seed)
  
  df <- json_to_dataframe(data)
  
  if (!target %in% names(df)) {
    stop(paste("Target variable", target, "not found"))
  }
  
  if (is.null(predictors) || length(predictors) == 0) {
    predictors <- setdiff(names(df), target)
  }
  
  predictors <- intersect(predictors, names(df))
  model_data <- na.omit(df[, c(target, predictors)])
  
  X <- prepare_xgb_features(model_data[, predictors, drop = FALSE])
  y <- model_data[[target]]
  
  if (task == "classification") {
    if (is.character(y) || is.factor(y)) {
      y <- as.factor(y)
      n_classes <- length(levels(y))
      y <- as.numeric(y) - 1
    } else {
      n_classes <- length(unique(y))
    }
    
    objective <- if (n_classes == 2) "binary:logistic" else "multi:softprob"
    eval_metric <- if (n_classes == 2) "auc" else "mlogloss"
  } else {
    y <- as.numeric(y)
    objective <- "reg:squarederror"
    eval_metric <- "rmse"
    n_classes <- NULL
  }
  
  dtrain <- xgb.DMatrix(data = as.matrix(X), label = y)
  
  params <- list(
    objective = objective,
    max_depth = max_depth,
    eta = eta,
    subsample = 0.8,
    colsample_bytree = 0.8,
    eval_metric = eval_metric
  )
  
  if (task == "classification" && n_classes > 2) {
    params$num_class <- n_classes
  }
  
  cv_result <- xgb.cv(
    params = params,
    data = dtrain,
    nrounds = nrounds,
    nfold = nfold,
    early_stopping_rounds = 10,
    verbose = 0
  )
  
  eval_log <- cv_result$evaluation_log
  
  list(
    task = task,
    nfold = nfold,
    best_iteration = cv_result$best_iteration,
    best_score = cv_result$evaluation_log[[paste0("test_", eval_metric, "_mean")]][cv_result$best_iteration],
    evaluation_history = list(
      train_mean = as.list(eval_log[[2]]),
      train_std = as.list(eval_log[[3]]),
      test_mean = as.list(eval_log[[4]]),
      test_std = as.list(eval_log[[5]])
    ),
    parameters = params
  )
}

# Hyperparameter Tuning (Grid Search)
xgboost_tune <- function(data, target, predictors = NULL,
                          task = "classification",
                          max_depth_range = c(3, 6, 9),
                          eta_range = c(0.1, 0.3),
                          nfold = 3, nrounds = 50, seed = 42) {
  set.seed(seed)
  
  df <- json_to_dataframe(data)
  
  if (is.null(predictors)) {
    predictors <- setdiff(names(df), target)
  }
  
  predictors <- intersect(predictors, names(df))
  model_data <- na.omit(df[, c(target, predictors)])
  
  X <- prepare_xgb_features(model_data[, predictors, drop = FALSE])
  y <- model_data[[target]]
  
  if (task == "classification") {
    y <- as.numeric(as.factor(y)) - 1
    n_classes <- length(unique(y))
    objective <- if (n_classes == 2) "binary:logistic" else "multi:softprob"
    eval_metric <- if (n_classes == 2) "auc" else "mlogloss"
  } else {
    y <- as.numeric(y)
    objective <- "reg:squarederror"
    eval_metric <- "rmse"
    n_classes <- NULL
  }
  
  dtrain <- xgb.DMatrix(data = as.matrix(X), label = y)
  
  # Grid search
  results <- list()
  
  for (depth in max_depth_range) {
    for (lr in eta_range) {
      params <- list(
        objective = objective,
        max_depth = depth,
        eta = lr,
        subsample = 0.8,
        colsample_bytree = 0.8,
        eval_metric = eval_metric
      )
      
      if (task == "classification" && n_classes > 2) {
        params$num_class <- n_classes
      }
      
      cv_result <- xgb.cv(
        params = params,
        data = dtrain,
        nrounds = nrounds,
        nfold = nfold,
        early_stopping_rounds = 5,
        verbose = 0
      )
      
      best_score <- cv_result$evaluation_log[[paste0("test_", eval_metric, "_mean")]][cv_result$best_iteration]
      
      results[[length(results) + 1]] <- list(
        max_depth = depth,
        eta = lr,
        best_iteration = cv_result$best_iteration,
        best_score = best_score
      )
    }
  }
  
  # Find best
  if (task == "classification" && eval_metric == "auc") {
    best_idx <- which.max(sapply(results, function(x) x$best_score))
  } else {
    best_idx <- which.min(sapply(results, function(x) x$best_score))
  }
  
  list(
    task = task,
    eval_metric = eval_metric,
    all_results = results,
    best_params = results[[best_idx]],
    recommendation = paste0(
      "Recommended: max_depth=", results[[best_idx]]$max_depth,
      ", eta=", results[[best_idx]]$eta
    )
  )
}
