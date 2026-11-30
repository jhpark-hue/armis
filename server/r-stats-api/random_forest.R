# Random Forest Analysis Module for R Statistics API
# Supports: Classification, Regression, Feature Importance

library(randomForest)

# Perform Random Forest Analysis
perform_random_forest <- function(data, target, predictors = NULL,
                                   n_trees = 500, mtry = NULL,
                                   task = "classification", 
                                   test_split = 0.2, seed = 42) {
  set.seed(seed)
  
  df <- json_to_dataframe(data)
  
  # Validate target exists
  if (!target %in% names(df)) {
    stop(paste("Target variable", target, "not found in data"))
  }
  
  # Select predictors
  if (is.null(predictors) || length(predictors) == 0) {
    predictors <- setdiff(names(df), target)
  }
  
  # Filter to existing columns
  predictors <- intersect(predictors, names(df))
  
  if (length(predictors) == 0) {
    stop("No valid predictor columns found")
  }
  
  # Prepare data
  model_data <- df[, c(target, predictors), drop = FALSE]
  model_data <- na.omit(model_data)
  
  if (nrow(model_data) < 20) {
    stop("Insufficient data for random forest (minimum 20 observations)")
  }
  
  # Encode categorical predictors
  for (col in predictors) {
    if (is.character(model_data[[col]])) {
      model_data[[col]] <- as.factor(model_data[[col]])
    }
  }
  
  # Prepare target
  if (task == "classification") {
    model_data[[target]] <- as.factor(model_data[[target]])
    n_classes <- length(levels(model_data[[target]]))
    if (n_classes < 2) {
      stop("Classification requires at least 2 classes")
    }
    if (n_classes > 50) {
      warning("Large number of classes may affect performance")
    }
  } else {
    model_data[[target]] <- as.numeric(model_data[[target]])
  }
  
  # Train/test split
  split <- train_test_split(model_data, test_size = test_split, seed = seed)
  train_data <- split$train
  test_data <- split$test
  
  # Set mtry if not specified
  if (is.null(mtry)) {
    mtry <- if (task == "classification") {
      floor(sqrt(length(predictors)))
    } else {
      max(floor(length(predictors) / 3), 1)
    }
  }
  
  # Build formula
  formula <- as.formula(paste(target, "~", paste(predictors, collapse = " + ")))
  
  # Fit Random Forest
  rf_model <- randomForest(
    formula,
    data = train_data,
    ntree = n_trees,
    mtry = mtry,
    importance = TRUE,
    keep.forest = TRUE
  )
  
  # Predictions
  train_pred <- predict(rf_model, newdata = train_data)
  test_pred <- predict(rf_model, newdata = test_data)
  
  # Feature importance
  importance_df <- as.data.frame(importance(rf_model))
  importance_df$Variable <- rownames(importance_df)
  
  if (task == "classification") {
    importance_df <- importance_df[order(-importance_df$MeanDecreaseGini), ]
    importance_list <- lapply(1:nrow(importance_df), function(i) {
      list(
        variable = importance_df$Variable[i],
        mean_decrease_accuracy = importance_df$MeanDecreaseAccuracy[i],
        mean_decrease_gini = importance_df$MeanDecreaseGini[i]
      )
    })
  } else {
    importance_df <- importance_df[order(-importance_df$`%IncMSE`), ]
    importance_list <- lapply(1:nrow(importance_df), function(i) {
      list(
        variable = importance_df$Variable[i],
        percent_inc_mse = importance_df$`%IncMSE`[i],
        inc_node_purity = importance_df$IncNodePurity[i]
      )
    })
  }
  
  # Calculate metrics
  if (task == "classification") {
    train_metrics <- calc_classification_metrics(train_data[[target]], train_pred)
    test_metrics <- calc_classification_metrics(test_data[[target]], test_pred)
    
    # OOB error rate
    oob_error <- rf_model$err.rate[n_trees, "OOB"]
    
    result <- list(
      task = "classification",
      n_trees = n_trees,
      mtry = mtry,
      n_classes = n_classes,
      class_labels = levels(model_data[[target]]),
      train_metrics = train_metrics,
      test_metrics = test_metrics,
      oob_error_rate = oob_error,
      feature_importance = importance_list,
      model_summary = list(
        n_train = nrow(train_data),
        n_test = nrow(test_data),
        n_predictors = length(predictors),
        predictors = predictors
      )
    )
  } else {
    train_metrics <- calc_regression_metrics(train_data[[target]], train_pred)
    test_metrics <- calc_regression_metrics(test_data[[target]], test_pred)
    
    result <- list(
      task = "regression",
      n_trees = n_trees,
      mtry = mtry,
      train_metrics = train_metrics,
      test_metrics = test_metrics,
      var_explained = rf_model$rsq[n_trees] * 100,
      feature_importance = importance_list,
      model_summary = list(
        n_train = nrow(train_data),
        n_test = nrow(test_data),
        n_predictors = length(predictors),
        predictors = predictors
      )
    )
  }
  
  # Add tree complexity info
  result$tree_info <- list(
    avg_tree_depth = mean(sapply(1:min(10, n_trees), function(i) {
      getTree(rf_model, k = i, labelVar = FALSE) |> nrow()
    })),
    total_nodes = sum(rf_model$forest$nodestatus != 0)
  )
  
  result
}

# Feature Importance Analysis (standalone)
analyze_feature_importance <- function(data, target, method = "random_forest",
                                        n_trees = 100) {
  df <- json_to_dataframe(data)
  
  if (!target %in% names(df)) {
    stop(paste("Target variable", target, "not found"))
  }
  
  predictors <- setdiff(names(df), target)
  predictors <- predictors[sapply(df[predictors], function(x) is.numeric(x) || is.factor(x) || is.character(x))]
  
  if (length(predictors) == 0) {
    stop("No valid predictor columns found")
  }
  
  model_data <- df[, c(target, predictors), drop = FALSE]
  model_data <- na.omit(model_data)
  
  # Encode categoricals
  for (col in predictors) {
    if (is.character(model_data[[col]])) {
      model_data[[col]] <- as.factor(model_data[[col]])
    }
  }
  
  # Determine task type
  target_col <- model_data[[target]]
  is_classification <- is.factor(target_col) || is.character(target_col) || 
                       length(unique(target_col)) <= 10
  
  if (is_classification) {
    model_data[[target]] <- as.factor(model_data[[target]])
  } else {
    model_data[[target]] <- as.numeric(model_data[[target]])
  }
  
  if (method == "random_forest") {
    formula <- as.formula(paste(target, "~", paste(predictors, collapse = " + ")))
    
    rf_model <- randomForest(
      formula,
      data = model_data,
      ntree = n_trees,
      importance = TRUE
    )
    
    importance_df <- as.data.frame(importance(rf_model))
    importance_df$Variable <- rownames(importance_df)
    
    if (is_classification) {
      importance_df <- importance_df[order(-importance_df$MeanDecreaseGini), ]
      importance_list <- lapply(1:nrow(importance_df), function(i) {
        list(
          rank = i,
          variable = importance_df$Variable[i],
          importance_score = importance_df$MeanDecreaseGini[i],
          accuracy_contribution = importance_df$MeanDecreaseAccuracy[i]
        )
      })
    } else {
      importance_df <- importance_df[order(-importance_df$`%IncMSE`), ]
      importance_list <- lapply(1:nrow(importance_df), function(i) {
        list(
          rank = i,
          variable = importance_df$Variable[i],
          importance_score = importance_df$`%IncMSE`[i],
          node_purity = importance_df$IncNodePurity[i]
        )
      })
    }
    
    list(
      method = "random_forest",
      task = if(is_classification) "classification" else "regression",
      n_trees = n_trees,
      n_variables = length(predictors),
      importance = importance_list,
      top_5 = importance_list[1:min(5, length(importance_list))],
      interpretation = list(
        most_important = importance_list[[1]]$variable,
        least_important = importance_list[[length(importance_list)]]$variable
      )
    )
    
  } else if (method == "permutation") {
    # Permutation importance
    formula <- as.formula(paste(target, "~", paste(predictors, collapse = " + ")))
    
    rf_model <- randomForest(formula, data = model_data, ntree = n_trees)
    
    baseline_pred <- predict(rf_model, newdata = model_data)
    
    if (is_classification) {
      baseline_error <- mean(baseline_pred != model_data[[target]])
    } else {
      baseline_error <- mean((baseline_pred - model_data[[target]])^2)
    }
    
    perm_importance <- sapply(predictors, function(var) {
      permuted <- model_data
      permuted[[var]] <- sample(permuted[[var]])
      perm_pred <- predict(rf_model, newdata = permuted)
      
      if (is_classification) {
        perm_error <- mean(perm_pred != model_data[[target]])
      } else {
        perm_error <- mean((perm_pred - model_data[[target]])^2)
      }
      
      perm_error - baseline_error
    })
    
    importance_df <- data.frame(
      Variable = names(perm_importance),
      Importance = perm_importance
    )
    importance_df <- importance_df[order(-importance_df$Importance), ]
    
    importance_list <- lapply(1:nrow(importance_df), function(i) {
      list(
        rank = i,
        variable = importance_df$Variable[i],
        importance_score = importance_df$Importance[i]
      )
    })
    
    list(
      method = "permutation",
      task = if(is_classification) "classification" else "regression",
      baseline_error = baseline_error,
      n_variables = length(predictors),
      importance = importance_list,
      top_5 = importance_list[1:min(5, length(importance_list))]
    )
  } else {
    stop(paste("Unknown method:", method))
  }
}

# Partial Dependence Plot data (for visualization)
get_partial_dependence <- function(data, target, variable, n_points = 50) {
  df <- json_to_dataframe(data)
  
  predictors <- setdiff(names(df), target)
  model_data <- na.omit(df[, c(target, predictors)])
  
  # Fit model
  formula <- as.formula(paste(target, "~", paste(predictors, collapse = " + ")))
  rf_model <- randomForest(formula, data = model_data, ntree = 100)
  
  # Generate grid for variable
  if (is.numeric(model_data[[variable]])) {
    grid_vals <- seq(min(model_data[[variable]], na.rm = TRUE),
                    max(model_data[[variable]], na.rm = TRUE),
                    length.out = n_points)
  } else {
    grid_vals <- unique(model_data[[variable]])
  }
  
  # Calculate partial dependence
  pd_values <- sapply(grid_vals, function(val) {
    temp_data <- model_data
    temp_data[[variable]] <- val
    mean(predict(rf_model, newdata = temp_data))
  })
  
  list(
    variable = variable,
    grid = as.list(grid_vals),
    partial_dependence = as.list(pd_values)
  )
}
