# ggplot2 Visualization Module for R Statistics API
# Supports: Various plot types with base64 encoding for API response

library(ggplot2)
library(scales)
library(grid)
library(grDevices)
library(base64enc)

# Get theme by name
get_ggplot_theme <- function(theme_name) {
  switch(theme_name,
    "minimal" = theme_minimal(),
    "classic" = theme_classic(),
    "bw" = theme_bw(),
    "dark" = theme_dark(),
    "light" = theme_light(),
    "void" = theme_void(),
    "gray" = theme_gray(),
    theme_minimal()  # default
  )
}

# Create ggplot and return as plot object
create_ggplot <- function(data, plot_type, x, y = NULL, color = NULL, 
                          facet = NULL, title = "", theme = "minimal") {
  df <- json_to_dataframe(data)
  
  # Validate x column exists
  if (!x %in% names(df)) {
    stop(paste("Column", x, "not found in data"))
  }
  
  # Base plot
  p <- ggplot(df, aes_string(x = x))
  
  # Add geometry based on plot type
  p <- switch(plot_type,
    "scatter" = {
      if (is.null(y) || !y %in% names(df)) {
        stop("Scatter plot requires valid y variable")
      }
      if (!is.null(color) && color %in% names(df)) {
        p + geom_point(aes_string(y = y, color = color), alpha = 0.7, size = 2)
      } else {
        p + geom_point(aes_string(y = y), alpha = 0.7, size = 2, color = "#3498db")
      }
    },
    "line" = {
      if (is.null(y) || !y %in% names(df)) {
        stop("Line plot requires valid y variable")
      }
      if (!is.null(color) && color %in% names(df)) {
        p + geom_line(aes_string(y = y, color = color, group = color), size = 1) +
            geom_point(aes_string(y = y, color = color), size = 2)
      } else {
        p + geom_line(aes_string(y = y), size = 1, color = "#3498db") +
            geom_point(aes_string(y = y), size = 2, color = "#2980b9")
      }
    },
    "bar" = {
      if (!is.null(y) && y %in% names(df)) {
        if (!is.null(color) && color %in% names(df)) {
          p + geom_bar(aes_string(y = y, fill = color), stat = "identity", position = "dodge")
        } else {
          p + geom_bar(aes_string(y = y), stat = "identity", fill = "#3498db")
        }
      } else {
        if (!is.null(color) && color %in% names(df)) {
          p + geom_bar(aes_string(fill = color))
        } else {
          p + geom_bar(fill = "#3498db")
        }
      }
    },
    "box" = {
      if (!is.null(y) && y %in% names(df)) {
        if (!is.null(color) && color %in% names(df)) {
          p + geom_boxplot(aes_string(y = y, fill = color), alpha = 0.7)
        } else {
          p + geom_boxplot(aes_string(y = y), fill = "#3498db", alpha = 0.7)
        }
      } else {
        p + geom_boxplot(aes_string(y = x), fill = "#3498db", alpha = 0.7)
      }
    },
    "histogram" = {
      if (!is.null(color) && color %in% names(df)) {
        p + geom_histogram(aes_string(fill = color), bins = 30, alpha = 0.7, position = "identity")
      } else {
        p + geom_histogram(bins = 30, fill = "#3498db", color = "white", alpha = 0.7)
      }
    },
    "density" = {
      if (!is.null(color) && color %in% names(df)) {
        p + geom_density(aes_string(fill = color), alpha = 0.5)
      } else {
        p + geom_density(fill = "#3498db", alpha = 0.5)
      }
    },
    "violin" = {
      if (!is.null(y) && y %in% names(df)) {
        if (!is.null(color) && color %in% names(df)) {
          p + geom_violin(aes_string(y = y, fill = color), alpha = 0.7)
        } else {
          p + geom_violin(aes_string(y = y), fill = "#3498db", alpha = 0.7)
        }
      } else {
        stop("Violin plot requires y variable")
      }
    },
    "area" = {
      if (is.null(y) || !y %in% names(df)) {
        stop("Area plot requires valid y variable")
      }
      if (!is.null(color) && color %in% names(df)) {
        p + geom_area(aes_string(y = y, fill = color), alpha = 0.7)
      } else {
        p + geom_area(aes_string(y = y), fill = "#3498db", alpha = 0.7)
      }
    },
    {
      # Default to scatter if y exists, histogram otherwise
      if (!is.null(y) && y %in% names(df)) {
        p + geom_point(aes_string(y = y), alpha = 0.7, color = "#3498db")
      } else {
        p + geom_histogram(bins = 30, fill = "#3498db", alpha = 0.7)
      }
    }
  )
  
  # Add faceting if specified
  if (!is.null(facet) && facet %in% names(df)) {
    p <- p + facet_wrap(as.formula(paste("~", facet)))
  }
  
  # Add title and theme
  p <- p + 
    labs(title = title) +
    get_ggplot_theme(theme) +
    theme(
      plot.title = element_text(hjust = 0.5, size = 14, face = "bold"),
      axis.text = element_text(size = 10),
      axis.title = element_text(size = 11)
    )
  
  print(p)
}

# Create ggplot and return as base64 encoded PNG
create_ggplot_base64 <- function(data, plot_type, x, y = NULL, color = NULL,
                                  facet = NULL, title = "", theme = "minimal",
                                  width = 800, height = 600, dpi = 100) {
  df <- json_to_dataframe(data)
  
  # Create temporary file
  tmp_file <- tempfile(fileext = ".png")
  
  # Open PNG device
  png(tmp_file, width = width, height = height, res = dpi)
  
  tryCatch({
    # Create the plot
    create_ggplot(df, plot_type, x, y, color, facet, title, theme)
    dev.off()
    
    # Read and encode
    raw_img <- readBin(tmp_file, "raw", file.info(tmp_file)$size)
    base64_img <- base64encode(raw_img)
    
    list(base64 = paste0("data:image/png;base64,", base64_img))
  }, error = function(e) {
    dev.off()
    stop(e$message)
  }, finally = {
    if (file.exists(tmp_file)) file.remove(tmp_file)
  })
}

# Create heatmap and return as base64
create_heatmap_base64 <- function(data, x, y, fill, title = "Heatmap",
                                   width = 800, height = 600, dpi = 100) {
  df <- json_to_dataframe(data)
  
  validate_columns(df, c(x, y, fill))
  
  tmp_file <- tempfile(fileext = ".png")
  png(tmp_file, width = width, height = height, res = dpi)
  
  tryCatch({
    p <- ggplot(df, aes_string(x = x, y = y, fill = fill)) +
      geom_tile(color = "white", size = 0.5) +
      scale_fill_gradient2(low = "#2980b9", mid = "white", high = "#e74c3c", 
                          midpoint = median(df[[fill]], na.rm = TRUE)) +
      labs(title = title) +
      theme_minimal() +
      theme(
        plot.title = element_text(hjust = 0.5, size = 14, face = "bold"),
        axis.text.x = element_text(angle = 45, hjust = 1),
        panel.grid = element_blank()
      )
    
    print(p)
    dev.off()
    
    raw_img <- readBin(tmp_file, "raw", file.info(tmp_file)$size)
    base64_img <- base64encode(raw_img)
    
    list(base64 = paste0("data:image/png;base64,", base64_img))
  }, error = function(e) {
    dev.off()
    stop(e$message)
  }, finally = {
    if (file.exists(tmp_file)) file.remove(tmp_file)
  })
}

# Create distribution plot (histogram + density) and return as base64
create_distribution_plot_base64 <- function(data, variable, bins = 30,
                                             show_density = TRUE, title = "Distribution",
                                             width = 800, height = 600, dpi = 100) {
  df <- json_to_dataframe(data)
  validate_columns(df, variable)
  
  tmp_file <- tempfile(fileext = ".png")
  png(tmp_file, width = width, height = height, res = dpi)
  
  tryCatch({
    p <- ggplot(df, aes_string(x = variable)) +
      geom_histogram(aes(y = after_stat(density)), bins = bins, 
                     fill = "#3498db", color = "white", alpha = 0.7)
    
    if (show_density) {
      p <- p + geom_density(color = "#e74c3c", size = 1.2)
    }
    
    # Add mean and median lines
    mean_val <- mean(df[[variable]], na.rm = TRUE)
    median_val <- median(df[[variable]], na.rm = TRUE)
    
    p <- p +
      geom_vline(xintercept = mean_val, color = "#2ecc71", linetype = "dashed", size = 1) +
      geom_vline(xintercept = median_val, color = "#f39c12", linetype = "dotted", size = 1) +
      labs(title = title, 
           subtitle = paste0("Mean: ", round(mean_val, 2), " | Median: ", round(median_val, 2))) +
      theme_minimal() +
      theme(
        plot.title = element_text(hjust = 0.5, size = 14, face = "bold"),
        plot.subtitle = element_text(hjust = 0.5, size = 10)
      )
    
    print(p)
    dev.off()
    
    raw_img <- readBin(tmp_file, "raw", file.info(tmp_file)$size)
    base64_img <- base64encode(raw_img)
    
    list(base64 = paste0("data:image/png;base64,", base64_img))
  }, error = function(e) {
    dev.off()
    stop(e$message)
  }, finally = {
    if (file.exists(tmp_file)) file.remove(tmp_file)
  })
}

# Create correlation plot and return as base64
create_correlation_plot_base64 <- function(data, method = "pearson", 
                                            title = "Correlation Matrix",
                                            width = 800, height = 800, dpi = 100) {
  df <- json_to_dataframe(data)
  
  # Select only numeric columns
  numeric_df <- df[, sapply(df, is.numeric), drop = FALSE]
  
  if (ncol(numeric_df) < 2) {
    stop("Need at least 2 numeric columns for correlation matrix")
  }
  
  # Calculate correlation matrix
  cor_matrix <- cor(numeric_df, use = "pairwise.complete.obs", method = method)
  
  # Convert to long format for ggplot
  cor_df <- as.data.frame(as.table(cor_matrix))
  names(cor_df) <- c("Var1", "Var2", "Correlation")
  
  tmp_file <- tempfile(fileext = ".png")
  png(tmp_file, width = width, height = height, res = dpi)
  
  tryCatch({
    p <- ggplot(cor_df, aes(x = Var1, y = Var2, fill = Correlation)) +
      geom_tile(color = "white", size = 0.5) +
      geom_text(aes(label = round(Correlation, 2)), color = "black", size = 3) +
      scale_fill_gradient2(low = "#2980b9", mid = "white", high = "#e74c3c",
                          midpoint = 0, limits = c(-1, 1)) +
      labs(title = title, subtitle = paste0("Method: ", method)) +
      theme_minimal() +
      theme(
        plot.title = element_text(hjust = 0.5, size = 14, face = "bold"),
        plot.subtitle = element_text(hjust = 0.5, size = 10),
        axis.text.x = element_text(angle = 45, hjust = 1),
        axis.title = element_blank(),
        panel.grid = element_blank()
      ) +
      coord_fixed()
    
    print(p)
    dev.off()
    
    raw_img <- readBin(tmp_file, "raw", file.info(tmp_file)$size)
    base64_img <- base64encode(raw_img)
    
    # Convert correlation matrix to list
    cor_list <- as.list(as.data.frame(cor_matrix))
    
    list(
      base64 = paste0("data:image/png;base64,", base64_img),
      correlation_matrix = cor_list
    )
  }, error = function(e) {
    dev.off()
    stop(e$message)
  }, finally = {
    if (file.exists(tmp_file)) file.remove(tmp_file)
  })
}

# Create time series plot
create_timeseries_plot_base64 <- function(data, date_column, value_column,
                                           title = "Time Series", 
                                           show_trend = TRUE,
                                           width = 1000, height = 500, dpi = 100) {
  df <- json_to_dataframe(data)
  validate_columns(df, c(date_column, value_column))
  
  # Convert date column
  df[[date_column]] <- as.Date(df[[date_column]])
  
  tmp_file <- tempfile(fileext = ".png")
  png(tmp_file, width = width, height = height, res = dpi)
  
  tryCatch({
    p <- ggplot(df, aes_string(x = date_column, y = value_column)) +
      geom_line(color = "#3498db", size = 1) +
      geom_point(color = "#2980b9", size = 1.5, alpha = 0.7)
    
    if (show_trend) {
      p <- p + geom_smooth(method = "loess", color = "#e74c3c", 
                          linetype = "dashed", se = TRUE, alpha = 0.2)
    }
    
    p <- p +
      labs(title = title) +
      scale_x_date(labels = date_format("%Y-%m")) +
      theme_minimal() +
      theme(
        plot.title = element_text(hjust = 0.5, size = 14, face = "bold"),
        axis.text.x = element_text(angle = 45, hjust = 1)
      )
    
    print(p)
    dev.off()
    
    raw_img <- readBin(tmp_file, "raw", file.info(tmp_file)$size)
    base64_img <- base64encode(raw_img)
    
    list(base64 = paste0("data:image/png;base64,", base64_img))
  }, error = function(e) {
    dev.off()
    stop(e$message)
  }, finally = {
    if (file.exists(tmp_file)) file.remove(tmp_file)
  })
}

# Create multi-panel comparison plot
create_comparison_plot_base64 <- function(data, x, y, group,
                                           title = "Comparison",
                                           width = 1000, height = 600, dpi = 100) {
  df <- json_to_dataframe(data)
  validate_columns(df, c(x, y, group))
  
  tmp_file <- tempfile(fileext = ".png")
  png(tmp_file, width = width, height = height, res = dpi)
  
  tryCatch({
    p <- ggplot(df, aes_string(x = x, y = y, color = group)) +
      geom_point(alpha = 0.6, size = 2) +
      geom_smooth(method = "lm", se = FALSE, linetype = "dashed") +
      facet_wrap(as.formula(paste("~", group)), scales = "free") +
      labs(title = title) +
      theme_minimal() +
      theme(
        plot.title = element_text(hjust = 0.5, size = 14, face = "bold"),
        legend.position = "bottom"
      )
    
    print(p)
    dev.off()
    
    raw_img <- readBin(tmp_file, "raw", file.info(tmp_file)$size)
    base64_img <- base64encode(raw_img)
    
    list(base64 = paste0("data:image/png;base64,", base64_img))
  }, error = function(e) {
    dev.off()
    stop(e$message)
  }, finally = {
    if (file.exists(tmp_file)) file.remove(tmp_file)
  })
}
