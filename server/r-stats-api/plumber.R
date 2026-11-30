#!/usr/bin/env Rscript
#* R Statistics Analysis API
#* Plumber-based RESTful API for advanced statistical analysis
#* 
#* Supports: Time Series, Bayesian Statistics, ggplot2 Visualization,
#*           Random Forest, XGBoost Analysis

library(plumber)
library(jsonlite)
library(dplyr)
library(tidyr)

# Source analysis modules
source("time_series.R")
source("bayesian.R")
source("visualization.R")
source("random_forest.R")
source("xgboost_analysis.R")
source("utils.R")

#* @apiTitle R Statistics Analysis API
#* @apiDescription AI 빅데이터 분석 플랫폼 R 통계 엔진
#* @apiVersion 1.0.0

#* Health check endpoint
#* @get /health
function() {
  list(
    status = "healthy",
    service = "r-stats-api",
    version = "1.0.0",
    timestamp = Sys.time(),
    r_version = R.version.string,
    available_modules = c(
      "time_series",
      "bayesian",
      "visualization",
      "random_forest",
      "xgboost"
    )
  )
}

#* Get available analysis endpoints
#* @get /endpoints
function() {
  list(
    endpoints = list(
      time_series = list(
        arima = "/api/r/timeseries/arima",
        decomposition = "/api/r/timeseries/decomposition",
        forecast = "/api/r/timeseries/forecast",
        seasonal = "/api/r/timeseries/seasonal"
      ),
      bayesian = list(
        regression = "/api/r/bayesian/regression",
        inference = "/api/r/bayesian/inference",
        posterior = "/api/r/bayesian/posterior"
      ),
      visualization = list(
        plot = "/api/r/viz/plot",
        heatmap = "/api/r/viz/heatmap",
        distribution = "/api/r/viz/distribution",
        correlation = "/api/r/viz/correlation"
      ),
      machine_learning = list(
        random_forest = "/api/r/ml/random-forest",
        xgboost = "/api/r/ml/xgboost",
        feature_importance = "/api/r/ml/feature-importance"
      )
    )
  )
}


# ==================== TIME SERIES ANALYSIS ====================

#* ARIMA Time Series Analysis
#* @param data:object Time series data with date and value columns
#* @param date_column:string Name of the date column
#* @param value_column:string Name of the value column
#* @param order:array ARIMA order (p, d, q) - optional
#* @param seasonal:boolean Whether to include seasonal component
#* @param forecast_periods:integer Number of periods to forecast
#* @post /api/r/timeseries/arima
#* @serializer json
function(req) {
  tryCatch({
    body <- fromJSON(req$postBody)
    
    result <- perform_arima_analysis(
      data = body$data,
      date_column = body$date_column %||% "date",
      value_column = body$value_column %||% "value",
      order = body$order,
      seasonal = body$seasonal %||% FALSE,
      forecast_periods = body$forecast_periods %||% 12
    )
    
    list(
      success = TRUE,
      analysis_type = "arima",
      result = result
    )
  }, error = function(e) {
    list(
      success = FALSE,
      error = e$message,
      analysis_type = "arima"
    )
  })
}

#* Time Series Decomposition (Trend, Seasonal, Residual)
#* @param data:object Time series data
#* @param date_column:string Date column name
#* @param value_column:string Value column name
#* @param frequency:integer Seasonal frequency (e.g., 12 for monthly)
#* @param type:string Decomposition type: "additive" or "multiplicative"
#* @post /api/r/timeseries/decomposition
#* @serializer json
function(req) {
  tryCatch({
    body <- fromJSON(req$postBody)
    
    result <- perform_decomposition(
      data = body$data,
      date_column = body$date_column %||% "date",
      value_column = body$value_column %||% "value",
      frequency = body$frequency %||% 12,
      type = body$type %||% "additive"
    )
    
    list(
      success = TRUE,
      analysis_type = "decomposition",
      result = result
    )
  }, error = function(e) {
    list(
      success = FALSE,
      error = e$message,
      analysis_type = "decomposition"
    )
  })
}

#* Time Series Forecast with multiple methods
#* @param data:object Time series data
#* @param date_column:string Date column name
#* @param value_column:string Value column name
#* @param method:string Forecast method: "arima", "ets", "holt-winters", "prophet"
#* @param periods:integer Forecast horizon
#* @param confidence:number Confidence level (0.95 default)
#* @post /api/r/timeseries/forecast
#* @serializer json
function(req) {
  tryCatch({
    body <- fromJSON(req$postBody)
    
    result <- perform_forecast(
      data = body$data,
      date_column = body$date_column %||% "date",
      value_column = body$value_column %||% "value",
      method = body$method %||% "arima",
      periods = body$periods %||% 12,
      confidence = body$confidence %||% 0.95
    )
    
    list(
      success = TRUE,
      analysis_type = "forecast",
      method = body$method %||% "arima",
      result = result
    )
  }, error = function(e) {
    list(
      success = FALSE,
      error = e$message,
      analysis_type = "forecast"
    )
  })
}

#* Seasonal Pattern Analysis
#* @param data:object Time series data
#* @param date_column:string Date column name
#* @param value_column:string Value column name
#* @param frequency:integer Seasonal frequency
#* @post /api/r/timeseries/seasonal
#* @serializer json
function(req) {
  tryCatch({
    body <- fromJSON(req$postBody)
    
    result <- analyze_seasonality(
      data = body$data,
      date_column = body$date_column %||% "date",
      value_column = body$value_column %||% "value",
      frequency = body$frequency %||% 12
    )
    
    list(
      success = TRUE,
      analysis_type = "seasonal",
      result = result
    )
  }, error = function(e) {
    list(
      success = FALSE,
      error = e$message,
      analysis_type = "seasonal"
    )
  })
}


# ==================== BAYESIAN STATISTICS ====================

#* Bayesian Linear Regression
#* @param data:object Dataset for regression
#* @param target:string Target variable column name
#* @param predictors:array Predictor variable column names
#* @param priors:object Prior distributions (optional)
#* @param iterations:integer MCMC iterations
#* @param chains:integer Number of chains
#* @post /api/r/bayesian/regression
#* @serializer json
function(req) {
  tryCatch({
    body <- fromJSON(req$postBody)
    
    result <- perform_bayesian_regression(
      data = body$data,
      target = body$target,
      predictors = body$predictors,
      priors = body$priors,
      iterations = body$iterations %||% 2000,
      chains = body$chains %||% 4
    )
    
    list(
      success = TRUE,
      analysis_type = "bayesian_regression",
      result = result
    )
  }, error = function(e) {
    list(
      success = FALSE,
      error = e$message,
      analysis_type = "bayesian_regression"
    )
  })
}

#* Bayesian Inference for Parameters
#* @param data:object Sample data
#* @param parameter:string Parameter to estimate
#* @param prior_type:string Prior distribution type
#* @param prior_params:object Prior parameters
#* @post /api/r/bayesian/inference
#* @serializer json
function(req) {
  tryCatch({
    body <- fromJSON(req$postBody)
    
    result <- perform_bayesian_inference(
      data = body$data,
      parameter = body$parameter %||% "mean",
      prior_type = body$prior_type %||% "normal",
      prior_params = body$prior_params
    )
    
    list(
      success = TRUE,
      analysis_type = "bayesian_inference",
      result = result
    )
  }, error = function(e) {
    list(
      success = FALSE,
      error = e$message,
      analysis_type = "bayesian_inference"
    )
  })
}

#* Posterior Distribution Analysis
#* @param samples:array MCMC samples
#* @param credible_interval:number Credible interval level
#* @post /api/r/bayesian/posterior
#* @serializer json
function(req) {
  tryCatch({
    body <- fromJSON(req$postBody)
    
    result <- analyze_posterior(
      samples = body$samples,
      credible_interval = body$credible_interval %||% 0.95
    )
    
    list(
      success = TRUE,
      analysis_type = "posterior_analysis",
      result = result
    )
  }, error = function(e) {
    list(
      success = FALSE,
      error = e$message,
      analysis_type = "posterior_analysis"
    )
  })
}


# ==================== VISUALIZATION (ggplot2) ====================

#* Generate ggplot2 visualization
#* @param data:object Data for plotting
#* @param plot_type:string Type: "scatter", "line", "bar", "box", "histogram", "density"
#* @param x:string X-axis variable
#* @param y:string Y-axis variable (optional for some plots)
#* @param color:string Color grouping variable (optional)
#* @param facet:string Faceting variable (optional)
#* @param title:string Plot title
#* @param theme:string ggplot2 theme: "minimal", "classic", "bw", "dark"
#* @post /api/r/viz/plot
#* @serializer png list(width = 800, height = 600)
function(req) {
  body <- fromJSON(req$postBody)
  
  create_ggplot(
    data = body$data,
    plot_type = body$plot_type %||% "scatter",
    x = body$x,
    y = body$y,
    color = body$color,
    facet = body$facet,
    title = body$title %||% "",
    theme = body$theme %||% "minimal"
  )
}

#* Generate ggplot2 visualization (JSON response with base64)
#* @param data:object Data for plotting
#* @param plot_type:string Type: "scatter", "line", "bar", "box", "histogram", "density"
#* @param x:string X-axis variable
#* @param y:string Y-axis variable (optional for some plots)
#* @param color:string Color grouping variable (optional)
#* @param title:string Plot title
#* @param theme:string ggplot2 theme
#* @post /api/r/viz/plot-json
#* @serializer json
function(req) {
  tryCatch({
    body <- fromJSON(req$postBody)
    
    result <- create_ggplot_base64(
      data = body$data,
      plot_type = body$plot_type %||% "scatter",
      x = body$x,
      y = body$y,
      color = body$color,
      facet = body$facet,
      title = body$title %||% "",
      theme = body$theme %||% "minimal"
    )
    
    list(
      success = TRUE,
      plot_type = body$plot_type %||% "scatter",
      image_base64 = result$base64,
      image_format = "png"
    )
  }, error = function(e) {
    list(
      success = FALSE,
      error = e$message
    )
  })
}

#* Heatmap visualization
#* @param data:object Matrix data for heatmap
#* @param x:string X-axis variable
#* @param y:string Y-axis variable
#* @param fill:string Value variable for color intensity
#* @param title:string Plot title
#* @post /api/r/viz/heatmap
#* @serializer json
function(req) {
  tryCatch({
    body <- fromJSON(req$postBody)
    
    result <- create_heatmap_base64(
      data = body$data,
      x = body$x,
      y = body$y,
      fill = body$fill,
      title = body$title %||% "Heatmap"
    )
    
    list(
      success = TRUE,
      plot_type = "heatmap",
      image_base64 = result$base64,
      image_format = "png"
    )
  }, error = function(e) {
    list(
      success = FALSE,
      error = e$message
    )
  })
}

#* Distribution visualization (histogram + density)
#* @param data:object Data for distribution plot
#* @param variable:string Variable to plot
#* @param bins:integer Number of histogram bins
#* @param show_density:boolean Overlay density curve
#* @param title:string Plot title
#* @post /api/r/viz/distribution
#* @serializer json
function(req) {
  tryCatch({
    body <- fromJSON(req$postBody)
    
    result <- create_distribution_plot_base64(
      data = body$data,
      variable = body$variable,
      bins = body$bins %||% 30,
      show_density = body$show_density %||% TRUE,
      title = body$title %||% "Distribution"
    )
    
    list(
      success = TRUE,
      plot_type = "distribution",
      image_base64 = result$base64,
      image_format = "png"
    )
  }, error = function(e) {
    list(
      success = FALSE,
      error = e$message
    )
  })
}

#* Correlation matrix visualization
#* @param data:object Numeric data for correlation
#* @param method:string Correlation method: "pearson", "spearman", "kendall"
#* @param title:string Plot title
#* @post /api/r/viz/correlation
#* @serializer json
function(req) {
  tryCatch({
    body <- fromJSON(req$postBody)
    
    result <- create_correlation_plot_base64(
      data = body$data,
      method = body$method %||% "pearson",
      title = body$title %||% "Correlation Matrix"
    )
    
    list(
      success = TRUE,
      plot_type = "correlation",
      method = body$method %||% "pearson",
      image_base64 = result$base64,
      correlation_matrix = result$correlation_matrix,
      image_format = "png"
    )
  }, error = function(e) {
    list(
      success = FALSE,
      error = e$message
    )
  })
}


# ==================== MACHINE LEARNING ====================

#* Random Forest Analysis
#* @param data:object Training data
#* @param target:string Target variable column
#* @param predictors:array Predictor column names (optional, uses all if not specified)
#* @param n_trees:integer Number of trees
#* @param mtry:integer Number of variables at each split
#* @param task:string "classification" or "regression"
#* @param test_split:number Train/test split ratio
#* @post /api/r/ml/random-forest
#* @serializer json
function(req) {
  tryCatch({
    body <- fromJSON(req$postBody)
    
    result <- perform_random_forest(
      data = body$data,
      target = body$target,
      predictors = body$predictors,
      n_trees = body$n_trees %||% 500,
      mtry = body$mtry,
      task = body$task %||% "classification",
      test_split = body$test_split %||% 0.2
    )
    
    list(
      success = TRUE,
      analysis_type = "random_forest",
      task = body$task %||% "classification",
      result = result
    )
  }, error = function(e) {
    list(
      success = FALSE,
      error = e$message,
      analysis_type = "random_forest"
    )
  })
}

#* XGBoost Analysis
#* @param data:object Training data
#* @param target:string Target variable column
#* @param predictors:array Predictor column names
#* @param task:string "classification" or "regression"
#* @param nrounds:integer Number of boosting rounds
#* @param max_depth:integer Maximum tree depth
#* @param eta:number Learning rate
#* @param early_stopping:integer Early stopping rounds
#* @param test_split:number Train/test split ratio
#* @post /api/r/ml/xgboost
#* @serializer json
function(req) {
  tryCatch({
    body <- fromJSON(req$postBody)
    
    result <- perform_xgboost(
      data = body$data,
      target = body$target,
      predictors = body$predictors,
      task = body$task %||% "classification",
      nrounds = body$nrounds %||% 100,
      max_depth = body$max_depth %||% 6,
      eta = body$eta %||% 0.3,
      early_stopping = body$early_stopping %||% 10,
      test_split = body$test_split %||% 0.2
    )
    
    list(
      success = TRUE,
      analysis_type = "xgboost",
      task = body$task %||% "classification",
      result = result
    )
  }, error = function(e) {
    list(
      success = FALSE,
      error = e$message,
      analysis_type = "xgboost"
    )
  })
}

#* Feature Importance Analysis
#* @param data:object Training data
#* @param target:string Target variable
#* @param method:string Method: "random_forest", "xgboost", "permutation"
#* @param n_trees:integer Number of trees (for RF)
#* @post /api/r/ml/feature-importance
#* @serializer json
function(req) {
  tryCatch({
    body <- fromJSON(req$postBody)
    
    result <- analyze_feature_importance(
      data = body$data,
      target = body$target,
      method = body$method %||% "random_forest",
      n_trees = body$n_trees %||% 100
    )
    
    list(
      success = TRUE,
      analysis_type = "feature_importance",
      method = body$method %||% "random_forest",
      result = result
    )
  }, error = function(e) {
    list(
      success = FALSE,
      error = e$message,
      analysis_type = "feature_importance"
    )
  })
}


# ==================== ENSEMBLE ANALYSIS ====================

#* Combined analysis with multiple methods
#* @param data:object Dataset
#* @param target:string Target variable
#* @param analysis_types:array Types: ["random_forest", "xgboost", "bayesian"]
#* @post /api/r/ensemble/analyze
#* @serializer json
function(req) {
  tryCatch({
    body <- fromJSON(req$postBody)
    
    results <- list()
    
    for (atype in body$analysis_types) {
      if (atype == "random_forest") {
        results$random_forest <- perform_random_forest(
          data = body$data,
          target = body$target,
          n_trees = 100
        )
      } else if (atype == "xgboost") {
        results$xgboost <- perform_xgboost(
          data = body$data,
          target = body$target,
          nrounds = 50
        )
      } else if (atype == "bayesian") {
        results$bayesian <- perform_bayesian_regression(
          data = body$data,
          target = body$target,
          iterations = 1000
        )
      }
    }
    
    list(
      success = TRUE,
      analysis_type = "ensemble",
      results = results
    )
  }, error = function(e) {
    list(
      success = FALSE,
      error = e$message,
      analysis_type = "ensemble"
    )
  })
}
